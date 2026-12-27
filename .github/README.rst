Forum Up
========

Explore a PLU-inspired campus, join discussions and control the same character from a mobile browser. This branch is a **local guest prototype**. Keep it on a trusted computer or private test network. The earlier walking map lives on main.

Quick start
-----------

Use Node.js 22.19 and npm. From the repository root run::

    npm ci
    npm run build
    npm test
    npm run forum
    npm run game

The forum command starts Docker Compose. Without Docker, run ``node server.mjs`` in a separate terminal instead of ``npm run forum``. Stop Node with Control+C and the container with ``docker compose down``. Node may print an experimental SQLite warning. Never serve the repository root with a static file server.

* **Game** — http://127.0.0.1:4181/ — open Play for the guided tour or Join session.
* **Forum** — http://127.0.0.1:4180/ — browse 56 campus boards and 14 other communities.
* **Team manager** — http://127.0.0.1:4181/manager.html#demo — open the game first, then compare the live camera with the forum sprite.
* **Profile** — http://127.0.0.1:4180/#profile — edit your browser-local page and check party progress.

First session
-------------

1. Move with WASD or arrows. Hold Shift to run. Press M for the map, C to follow and X to approach a door or exit. Q and E rotate an interior.
2. Press B for the forum or find the open book in Red Square. Choose a community, post a topic, reply and refresh. Social and interest boards stay separate from campus chat. Choose Hangout for casual plans, PUG (Pick Up Group) to find teammates, or Things to do for events. In All boards or Create, search for “LFG” to find PUG.
3. Jump with Space. Select a creature or press F to attack. Set keys 1–3 in Team under Campus hotkeys. Check the two party members' health, mana and stamina.
4. Toggle Auto in the manager. The campus runs combat in real time. It must stay connected. Watch for matching movement and experience across views. Browser suspension and network delays can interrupt playback.
5. Collect 1 scrap per creature or 3 per boss. In Workshop, spend 3 scrap to craft a field kit. Use it for up to 25 HP per party member or sell it for 5 coins. After defeat, the connected game restores the party after three seconds at Ness Family Chapel on floor three of the Karen Hille Phillips Center. Recovery keeps your XP. The whole chapel scene is a safe zone with no monsters or combat. Press X to exit to Red Square. The layout is illustrative.

Outside, rank 1 creatures only fight back. They strike every three seconds without heavy attacks. In solo interiors, nearby creatures can pursue you. Their rank increases every three levels up to rank 3. Shared encounters require deliberate engagement. Bosses reach rank 11 and require a direct selection with Auto off. Once you strike, you can turn Auto back on. Watch for a heavier third hit indoors and against bosses. Move away or use Defend or Dodge before impact.

Link a phone
------------

Start both services, then run ``npm run game:lan`` on trusted Wi-Fi. If prompted, supply the host's private IPv4 address after ``--``. Use the printed invite privately. Open the manager on the gateway and enter the host manager's one-time code under Link a phone. The Play menu's separate code links a trip save. Linking switches characters without merging progress. The gateway uses unencrypted HTTP. Stop it with Control+C after testing.

Host tools and data
-------------------

Forum posts use Guest. Profile settings, bookmarks and votes are browser-local. Temporary chat clears on restart. Keep ``server/forum.sqlite``, ``server/players.sqlite`` and link codes private. Back up the databases with services stopped before changing storage.

Open a discussion to report a topic or reply. Reports go to the local host. From the project root run ``node tools/review-reports.mjs list``. Replace ``list`` with ``hide ID``, ``restore ID`` or ``dismiss ID``. Refresh to see changes. Hiding a topic also hides its replies. Reports alone never remove posts. Short posting limits apply per address and may be shared by gateway users.

Development and checks
----------------------

* Edit ``website/forum/Board.jsx``, ``Profile.jsx`` or ``Sprite.jsx`` for the forum and ``application/Manager.jsx`` for the controller. Run ``npm run build`` after edits.
* Game rendering and inputs live in ``application/campus.js``. The game service uses ``application/play-service.mjs``, ``patrol.mjs`` and ``combat.js``. Restart the game after service changes. Restart the forum after changing ``server.mjs``.
* Run ``npm test`` for isolated checks. Run ``node tools/check-movement.mjs`` for the movement report in ``visuals_deliverables_design_concepts_ideas/interior-movement.html``.
* With both services running, use ``node tools/check-campus.mjs --live`` and ``node tools/check-network.mjs``. The gateway test runs on loopback. Check a physical phone separately.
* Run ``node tools/build-example-rooms.mjs`` to regenerate fictional interiors. After building and staging, run ``node tools/check-release.mjs`` to compare staged interiors with the generator and check excluded files and bundles.

Release limits
--------------

The 102 interiors are generated examples. Six places have no mapped outdoor location. Entrances and distances are approximate. Use official directions for real trips. Outdoor data in ``application/campus.json`` © `OpenStreetMap contributors <https://www.openstreetmap.org/copyright>`_ under the `Open Database License 1.0 <https://opendatacommons.org/licenses/odbl/1-0/>`_.

The 64-guest test simulates presence. Production capacity, authenticated accounts, public profiles, public moderation, authoritative competitive movement and PvP remain open. Live map refresh, the full story, adaptive NPC dialogue, player trading and broader life skills are unfinished.
