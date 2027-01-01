"""Persistent room storage; the tested Lewistopia game engine remains authoritative."""
import json
import re
import sqlite3
import subprocess
import secrets
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent

class GameError(Exception):
    pass

def engine(op, data=None, state=None, token=""):
    args = {"op": op, "data": data or {}, "state": state, "token": token}
    try:
        result = subprocess.run(
            ["node", str(ROOT / "engine.cjs")], input=json.dumps(args),
            capture_output=True, text=True, timeout=12, check=True,
        )
        out = json.loads(result.stdout)
    except FileNotFoundError as exc:
        raise GameError("Node.js is not installed. Install via packages.txt or locally.") from exc
    except (subprocess.SubprocessError, ValueError) as exc:
        raise GameError("Game engine unavailable. Please retry.") from exc
    if "error" in out:
        raise GameError(out["error"])
    return out

def now():
    return int(time.time() * 1000)

class Rooms:
    def __init__(self, path):
        self.path = str(path)
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, state TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS voice_rooms (code TEXT PRIMARY KEY, state TEXT NOT NULL)")
    def connect(self):
        return sqlite3.connect(self.path, timeout=15, isolation_level=None)
    # Voice signaling only: SDP/ICE descriptions, room presence and mute status.
    # Microphone audio is exchanged directly between browsers, never by this server.
    VOICE_TTL = 60_000
    VOICE_MSG_TTL = 60_000
    VOICE_INBOX_LIMIT = 160

    def voice_prune(self,r):
        voice=r.setdefault("voice",{})
        ts=now()
        for token in list(voice):
            if ts-voice[token]["seen"]>self.VOICE_TTL or token not in r["players"]:
                del voice[token]
        active={v["id"] for v in voice.values()}
        for v in voice.values():
            v["inbox"]=[m for m in v["inbox"] if ts-m["at"]<=self.VOICE_MSG_TTL and m["from"] in active]
        return voice

    def voice_snapshot(self,r,token,accepted=()):
        voice=self.voice_prune(r)
        me=voice.get(token)
        if me is None:
            return {"joined":False}
        return {"joined":True,"id":me["id"],
                "members":[{"id":v["id"],"name":r["players"][t]["name"],"muted":v["muted"]}
                           for t,v in voice.items()],
                "messages":[{k:m[k] for k in ("id","from","kind","payload")} for m in me["inbox"][:64]],
                "accepted":list(accepted)}

    def voice_action(self,r,token,data):
        voice=self.voice_prune(r)
        op=data.get("op")
        if op=="join":
            # A new explicit join invalidates any old browser connection for this player.
            voice[token]={"id":secrets.token_urlsafe(16),"seen":now(),"muted":False,
                          "inbox":[],"sent":{}}
            return self.voice_snapshot(r,token)
        me=voice.get(token)
        if not me or data.get("voiceId")!=me["id"]:
            return {"joined":False}
        if op=="leave":
            del voice[token]
            self.voice_prune(r)
            return {"joined":False}
        if op!="sync":
            return {"joined":False}
        me["seen"]=now()
        if type(data.get("muted")) is bool:
            me["muted"]=data["muted"]
        ack=data.get("ack",[])
        if isinstance(ack,list):
            ack={x for x in ack[:128] if isinstance(x,str)}
            me["inbox"]=[m for m in me["inbox"] if m["id"] not in ack]
        outgoing=data.get("outgoing",[])
        accepted=[]
        if not isinstance(outgoing,list):
            outgoing=[]
        peers={v["id"]:v for v in voice.values()}
        for item in outgoing[:64]:
            if not isinstance(item,dict):
                continue
            mid=item.get("id");target=item.get("to");kind=item.get("kind");payload=item.get("payload")
            if not isinstance(mid,str) or not 1<=len(mid)<=80:
                continue
            if mid in me["sent"]:
                accepted.append(mid)
                continue
            if not isinstance(target,str) or target==me["id"] or kind not in ("offer","answer","ice") or not isinstance(payload,dict):
                accepted.append(mid)
                continue
            # Only a small, explicitly allowlisted signaling payload is forwarded.
            if kind in ("offer","answer"):
                sdp=payload.get("sdp")
                if not isinstance(sdp,str) or not 1<=len(sdp)<=65_536:
                    accepted.append(mid);continue
                clean={"type":kind,"sdp":sdp}
            else:
                candidate=payload.get("candidate")
                sdp_mid=payload.get("sdpMid");line=payload.get("sdpMLineIndex")
                if not isinstance(candidate,str) or len(candidate)>4096 or (sdp_mid is not None and (not isinstance(sdp_mid,str) or len(sdp_mid)>256)) or (line is not None and (type(line) is not int or not 0<=line<=65535)):
                    accepted.append(mid);continue
                clean={"candidate":candidate,"sdpMid":sdp_mid,"sdpMLineIndex":line}
                uf=payload.get("usernameFragment")
                if isinstance(uf,str) and len(uf)<=256:clean["usernameFragment"]=uf
            dest=peers.get(target)
            if dest is not None:
                if len(dest["inbox"])>=self.VOICE_INBOX_LIMIT:
                    # Let the sender retry; never silently discard a pending offer.
                    continue
                dest["inbox"].append({"id":me["id"]+":"+mid,"from":me["id"],"kind":kind,"payload":clean,"at":now()})
            me["sent"][mid]=now()
            accepted.append(mid)
        me["sent"]={k:v for k,v in me["sent"].items() if now()-v<=self.VOICE_MSG_TTL}
        if len(me["sent"])>512:
            me["sent"]=dict(list(me["sent"].items())[-512:])
        return self.voice_snapshot(r,token,accepted)

    def voice_exchange(self, db, code, state, token, data):
        players={p["token"]:{"name":p["name"]} for p in state["p"] if not p.get("bot")}
        if not isinstance(token,str) or token not in players:
            raise GameError("Your seat was not found.")
        row=db.execute("SELECT state FROM voice_rooms WHERE code=?", (code,)).fetchone()
        room={"players":players,"voice":json.loads(row[0]) if row else {}}
        snapshot=self.voice_action(room,token,data)
        if room["voice"]:
            db.execute("INSERT INTO voice_rooms VALUES (?,?) ON CONFLICT(code) DO UPDATE SET state=excluded.state", (code,json.dumps(room["voice"])))
        else:
            db.execute("DELETE FROM voice_rooms WHERE code=?", (code,))
        return snapshot

    def request(self, op, data, token):
        if not isinstance(data, dict):
            raise GameError("Invalid request.")
        if op == "create":
            for _ in range(5):
                result = engine(op, data)
                code = result["code"]
                with self.connect() as db:
                    try:
                        db.execute("INSERT INTO rooms VALUES (?, ?)", (code, json.dumps(result["state"])))
                        return {"code": code, "token": result["token"], "state": result["view"]}
                    except sqlite3.IntegrityError:
                        continue
            raise GameError("Unable to create room; retry.")
        code = str(data.get("code", "")).strip().upper()
        if not re.fullmatch(r"[A-Z2-9]{6}", code):
            raise GameError("Enter a six-character room code.")
        if op not in {"join", "state", "action", "voice"}:
            raise GameError("Unknown request.")
        with self.connect() as db:
            # Only mutations lock the database; concurrent reads use WAL snapshots.
            voice_data=data.get("voice") if op=="state" else None
            mutating=op!="state" or isinstance(voice_data,dict)
            if mutating:
                db.execute("BEGIN IMMEDIATE")
            try:
                row = db.execute("SELECT state FROM rooms WHERE code=?", (code,)).fetchone()
                if row is None:
                    raise GameError("Room not found.")
                state=json.loads(row[0])
                if op=="voice":
                    snapshot=self.voice_exchange(db,code,state,token,data)
                    db.execute("COMMIT")
                    return snapshot
                result = engine(op, data, state, token)
                if op != "state":
                    db.execute("UPDATE rooms SET state=? WHERE code=?", (json.dumps(result["state"]), code))
                response={"code":code,"token":result["token"],"state":result["view"]}
                if isinstance(voice_data,dict):
                    response["voice"]=self.voice_exchange(db,code,state,token,{**voice_data,"op":"sync"})
                if mutating:
                    db.execute("COMMIT")
                return response
            except Exception:
                if db.in_transaction:
                    db.execute("ROLLBACK")
                raise
