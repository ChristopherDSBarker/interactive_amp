# PLU Walking Map

Explore Pacific Lutheran University in a top-down JavaScript and Canvas prototype. The camera follows the player as you move along paths and around buildings and water.

![Campus overview from OpenStreetMap geometry](overview.svg)

## Run locally

From the repository root, start a local web server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the walking map](http://127.0.0.1:8000/). Use WASD, the arrow keys, or the on-screen direction buttons. The yellow ring marks the player. The page loads the bundled map over HTTP, so opening the HTML file directly may fail.

## Map data

[gameMap.json](gameMap.json) contains the campus paths, buildings, roads and other map features. [game.js](game.js) draws the map, follows the player and checks collisions. Some doorways are generated for illustration. Use an official campus map for directions.

To rebuild the data, place an OpenStreetMap XML export in `map_data/plu_map-true.osm` and run `node tools/convertOsmXmlToGameMap.js`. This overwrites `gameMap.json`. If `data/raw/map.osm` exists, the converter uses it first. Raw exports are ignored by Git.

Map data and overview © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The derived map database is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
