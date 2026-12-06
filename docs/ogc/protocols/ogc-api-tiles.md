---
id: ogc-api-tiles
title: OGC API - Tiles
description: OGC API - Tiles (Vector Tiles)
slug: ogc-api-tiles
tags:
  - ogc
  - vector
  - tiles
  - protocol
  - api
---

# OGC API - Tiles
[OGC API - Tiles standard (Online)](https://docs.ogc.org/is/20-057/20-057.html) 🌐

[OGC API - Tiles - Part 1: Core (Offline)](../../../static/pdfs/manuals/20-057_OGC_API_Tiles_Part_1_Core.pdf "download") 📚

[OGC Two Dimensional Tile Matrix Set and Tile Set Metadata standard (Online)](https://docs.ogc.org/is/17-083r4/17-083r4.html) 🌐

The OGC API - Tiles standard defines building blocks for Web APIs that serve geospatial data split into tiles. It replaces the [WMTS](/docs/ogc/protocols/ogc-wmts) operation-based interface (`GetCapabilities`, `GetTile`) with plain REST resources that return JSON metadata and tiles over HTTP `GET`.

The standard supports any kind of tiled data (map images, coverages and vector features). **MapColonies uses it to serve vector tiles**, encoded as [Mapbox Vector Tiles (MVT)](https://github.com/mapbox/vector-tile-spec).

:::info
For the MapColonies vector tiles service and a step-by-step integration guide, see [Vector Tiles](/docs/MapColonies/vector/Services/vector-tiles).
:::

## Key concepts

| Term | Description |
|-|-|
| Collection | A data layer, e.g. `buildings` or `roads`. Each collection has its own tilesets. |
| Tile Matrix Set (TMS) | The tiling scheme: CRS, origin, tile size and the grid of every zoom level. |
| Tile Matrix | One zoom level in the tile matrix set, identified by `{tileMatrix}`. |
| Tileset | The tiles of one collection in one tile matrix set. Its metadata says which zoom levels and which rows and columns have data. |
| Tile | A single tile, addressed by `{tileMatrix}/{tileRow}/{tileCol}`. |

## Resources

The following table lists the resources relevant to vector tiles:

| Resource | Path | Description |
|-|-|-|
| Landing page | `/` | Links to the other resources of the API |
| Conformance | `/conformance` | The conformance classes the API implements |
| Tile matrix sets | `/tileMatrixSets` | The tile matrix sets the API supports |
| Tile matrix set | `/tileMatrixSets/{tileMatrixSetId}` | The full definition of a tile matrix set |
| Collections | `/collections` | All data layers (collections) |
| Collection | `/collections/{collectionId}` | Metadata of one collection, such as its extent |
| Vector tileset list | `/collections/{collectionId}/tiles` | The tilesets available for a collection |
| Vector tileset metadata | `/collections/{collectionId}/tiles/{tileMatrixSetId}` | The tileset's zoom range, limits, layers and tile URL template |
| Vector tile | `/collections/{collectionId}/tiles/{tileMatrixSetId}/{tileMatrix}/{tileRow}/{tileCol}` | A single vector tile |

:::warning
The tile path is `{tileMatrix}/{tileRow}/{tileCol}`, which is **`z/y/x`**, not `z/x/y`.
:::

### Response formats

JSON resources are selected with the `Accept: application/json` header, or with the `f=json` query parameter on most servers.

Vector tiles use the media type `application/vnd.mapbox-vector-tile`. Rather than building the tile URL by hand, take it from the templated `item` link of the tileset metadata (see [below](#tileset-metadata)).

## WorldCRS84Quad tile matrix set {#worldcrs84quad}

MapColonies vector tiles are served **only** in the `WorldCRS84Quad` tile matrix set:

| Property | Value |
|-|-|
| Identifier | `WorldCRS84Quad` |
| URI | `http://www.opengis.net/def/tilematrixset/OGC/1.0/WorldCRS84Quad` |
| CRS | `http://www.opengis.net/def/crs/OGC/1.3/CRS84` (WGS 84, longitude / latitude order) |
| Projection | Equirectangular (Plate Carrée), the same grid as `EPSG:4326` |
| Bounding box | `-180, -90, 180, 90` |
| Point of origin | `-180, 90` (top-left corner) |
| Tile size | 256 x 256 |
| Zoom level 0 | 2 x 1 tiles: one for the western hemisphere and one for the eastern hemisphere |

Each zoom level doubles the number of columns and rows of the level before it:

| Tile Matrix (zoom) | Matrix Width (columns) | Matrix Height (rows) | Tile size (degrees) | Cell size (degrees) |
|-|-|-|-|-|
| 0 | 2 | 1 | 180 | 0.703125 |
| 1 | 4 | 2 | 90 | 0.3515625 |
| 2 | 8 | 4 | 45 | 0.17578125 |
| 3 | 16 | 8 | 22.5 | 0.087890625 |
| z | 2<sup>z+1</sup> | 2<sup>z</sup> | 180 / 2<sup>z</sup> | 0.703125 / 2<sup>z</sup> |

:::caution
`WorldCRS84Quad` is **not** Web Mercator (`WebMercatorQuad` / `EPSG:3857`). The client map must use a geographic (`EPSG:4326`) projection and a tiling scheme with **2 x 1 tiles at zoom 0**, otherwise tiles are drawn in the wrong place.
:::

### Finding the tile for a coordinate

To find the tile that contains a longitude / latitude at zoom level `z`:

```javascript
const tileSizeDeg = 180 / 2 ** z;
const tileCol = Math.floor((lon + 180) / tileSizeDeg);
const tileRow = Math.floor((90 - lat) / tileSizeDeg);
```

And the bounding box of a tile:

```javascript
const minLon = -180 + tileCol * tileSizeDeg;
const maxLon = minLon + tileSizeDeg;
const maxLat = 90 - tileRow * tileSizeDeg;
const minLat = maxLat - tileSizeDeg;
```

## Tileset metadata {#tileset-metadata}

The tileset metadata is the equivalent of a layer in a WMTS `GetCapabilities` response. It tells you:

| Field | Description |
|-|-|
| `dataType` | `vector` for vector tiles |
| `crs` | The CRS of the tileset |
| `tileMatrixSetURI` | The tile matrix set, here `WorldCRS84Quad` |
| `links` | Includes the `self` link, a `http://www.opengis.net/def/rel/ogc/1.0/tiling-scheme` link to the tile matrix set definition and an `item` link with `"templated": true`, the URL template of the tiles |
| `tileMatrixSetLimits` | For each zoom level, the `minTileRow`, `maxTileRow`, `minTileCol` and `maxTileCol` that contain data. Zoom levels that are not listed are not available |
| `layers` | The MVT layers inside each tile, with their geometry type, zoom range and attribute schema |
| `boundingBox`, `centerPoint` | Optional. The extent of the data and a good point to start viewing it |

Example (abbreviated):

```json
{
  "title": "buildings",
  "dataType": "vector",
  "crs": "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
  "tileMatrixSetURI": "http://www.opengis.net/def/tilematrixset/OGC/1.0/WorldCRS84Quad",
  "links": [
    {
      "rel": "self",
      "type": "application/json",
      "href": "https://example.com/collections/buildings/tiles/WorldCRS84Quad"
    },
    {
      "rel": "http://www.opengis.net/def/rel/ogc/1.0/tiling-scheme",
      "type": "application/json",
      "href": "https://example.com/tileMatrixSets/WorldCRS84Quad"
    },
    {
      "rel": "item",
      "type": "application/vnd.mapbox-vector-tile",
      "templated": true,
      "href": "https://example.com/collections/buildings/tiles/WorldCRS84Quad/{tileMatrix}/{tileRow}/{tileCol}?f=mvt"
    }
  ],
  "tileMatrixSetLimits": [
    { "tileMatrix": "10", "minTileRow": 322, "maxTileRow": 344, "minTileCol": 1218, "maxTileCol": 1228 }
  ],
  "layers": [
    { "id": "buildings", "geometryDimension": 2, "minTileMatrix": "10", "maxTileMatrix": "16" }
  ]
}
```

## Tile responses

| Status | Meaning |
|-|-|
| `200` | The tile, encoded as MVT (`application/vnd.mapbox-vector-tile`) |
| `204` | The tile is inside the tileset limits but has no data. Treat it as an empty tile |
| `400` / `404` | The zoom level, row or column is outside the tile matrix set or the tileset limits |
