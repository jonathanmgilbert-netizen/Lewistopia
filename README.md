# Lewistopia — Isle of Stinson Frontier

A separate, New Hampshire-inspired edition of Wootan V3 for two to four explorers, human or computer. Reach 12 crowns to win.

## Deploy on Streamlit Community Cloud

1. Extract this ZIP. Create a **new** GitHub repository named **Lewistopia**. Do not overwrite the Wootan repository.
2. Upload the contents of the extracted Lewistopia-Streamlit folder to the new repository root. Preserve the component/ subfolder and all its image and audio files. Include app.py, backend.py, engine.cjs, game.js, requirements.txt, and packages.txt.
3. Sign in to [Streamlit Community Cloud](https://share.streamlit.io/). Choose **Create app** and select the Lewistopia repository.
4. Select branch main and entrypoint app.py. Choose a new available URL.
5. Deploy and share the app link with friends.

Enter your name and choose 0–3 computer opponents (one by default). Create a room, share its invite link or code with friends, then start the game.

## Lewistopia features

- Supplies appear in this order: Firewood, White sand, Loons, Fish, Granite. Resource artwork is also used on the map.
- Chapels and cathedrals replace the previous buildings; new building markers distinguish the two. Trails are unchanged.
- Expedition cards include Ranger, Bounty, Jewel and Pathfinder. Buying or selecting an expedition card opens its description.
- The goal is 12 crowns. At the end of a game, the winning human player's device plays “Well played my noble friend.” Each losing human player's device plays “You have been a worthy opponent.” Computer players have no device.
- Each device automatically attempts the appropriate announcement once per active room session. Browser autoplay restrictions may prevent playback; the result dialog contains a Play message button, and Game result reopens the dialog. Voice files are included in the component folder; no API key is required.
- Existing rules and piece limits are unchanged: 18 trails, 6 chapels, 5 cathedrals; 5 general 3:1 harbors and one 2:1 harbor per supply; discard half (rounded down) when a 7 is rolled and holding more than 7 supplies. The docked map drawer retains zoom, fit and panning.

## Local development

Python 3.12+ and Node.js 18+ (20+ recommended):

```sh
pip install -r requirements.txt
streamlit run app.py
```

Run tests from the project root:

```sh
python test_rooms.py
node test_map.cjs
node test_v3.cjs
node test_ui.cjs
```

The new lewistopia.sqlite database and lewistopia-seat-v1 browser storage key are independent of Wootan. The server uses SQLite; Streamlit Community Cloud restarts or rebuilds may erase rooms. No service keys or external database setup are required.

## Artwork and audio

Firewood, white sand, loon, brook trout and lake scenery: original generated illustrations. Granite: historical photograph *Old Man of the Mountain 4-26-03.jpg*, by Jeffrey Joseph, April 26, 2003, public domain, sourced from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Old_Man_of_the_Mountain_4-26-03.jpg). The end-game voice announcements are generated speech, trimmed and packaged as local MP3 files.
