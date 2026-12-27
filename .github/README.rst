Forum Up | updated_restored
===========================

Walk the isometric PLU campus, join local discussions from chat, or visit the forum independently. The root Markdown file describes the earlier prototype on main.

Start on your computer
----------------------

Use Node.js 22.19 and Docker with Compose. From the repository root run::

    npm ci
    npm run build
    npm test
    npm run forum
    npm run game

Open http://127.0.0.1:4181/ for the game or http://127.0.0.1:4180/ for the forum. Without Docker, run node server.mjs in a separate terminal instead of npm run forum. Stop Node with Control+C and the container with docker compose down. Avoid serving the project directory directly because it holds local databases.

First walk
----------

* Open the map with M. Select Auto walk. Use WASD or the direction pad to take over. Press C to follow your player.
* Press E to approach the entry or exit. Gold marks game doors. Public rooms are fictional examples. Use official campus directions for real trips.
* Press F or type /forum in chat. Close the board to keep walking.
* Open Play for a guided tour or a shared session. For trusted Wi-Fi only, start both services and run npm run game:lan. Keep invites and save codes private. This guest prototype is unsuitable for public internet hosting.

Check the running services
--------------------------

In another terminal run::

    npm test -- --live
    node tools/check-movement.mjs
    node tools/check-network.mjs

The report opens from visuals_deliverables_design_concepts_ideas/interior-movement.html. Rebuild example rooms with node tools/build-example-rooms.mjs. Drawings, original interior geometry, posts and player saves stay outside the release.

Outdoor data in application/campus.json © OpenStreetMap contributors (https://www.openstreetmap.org/copyright) under the Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). Positions and entrances are approximate.
