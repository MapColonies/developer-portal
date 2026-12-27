---
id: raster-map-service
slug: map-service
title: Map 🗺️
tags:
  - wmts
  - raster
  - API
---

# Map Service 🗺️

The raster map service uses the [WMTS](/docs/ogc/protocols/ogc-wmts) protocol which is a READ-ONLY Web Map Tile Service.
It's a standard protocol for serving pre-rendered or run-time computed georeferenced map tiles over the Internet.

It provides facilities for searching and retrieving raster layers data with the `GetCapabilities` and `GetTile` operations, all other operations are invalid.
For the full capabilities provided by the service see [GetCapabilities](#getcapabilities)

:::info
**Authentication must be integrated in order to communicate with Map and Catalog services.**<br/>
**See the principles [here](/docs/MapColonies/authentication)**
:::


## GetCapabilities
A WMTS server responding to a **GetCapabilities** request returns metadata about the service, including supported operations and parameters, and a list of the available layers.

Take the GetCapabilities URL from the layer's catalog record (the `WMTS` or `WMTS_KVP` link), as shown in [Getting started](/docs/MapColonies/Raster/Guides/raster-getting-started#step-3). A KVP GetCapabilities request looks like this:
```
GET request

<RASTER_SERVING_SERVICE_URL>/service?
REQUEST=GetCapabilities&
SERVICE=WMTS&
token=<TOKEN>
```

### WMTS layer consumption example

`<RASTER_SERVING_SERVICE_URL>/wmts/{Layer}/{TileMatrixSet}/{TileMatrix}/{TileCol}/{TileRow}.png`

**\{Layer\}** - the layer identifier, from the `name` attribute of the layer's catalog links (ex. ***Ortho_25cm***)

**\{TileMatrixSet\}** - define the grid name of the layer,

:::tip
**How to get Grid name?** Grid name (`TileMatrixSet`) can be reached by **GetCapabilities** response [Raster - Getting started / Step 3](/docs/MapColonies/Raster/Guides/raster-getting-started#step-3)
<figure>
    <img src={require("/img/map_proxy_getcap_ortho_example.png").default} style={{"display":"block","marginLeft":"auto","marginRight":"auto","width":"100%"}} />
</figure>
:::

See `<TileMatrixSetLink>` element for supported Grid names.

**\{TileMatrix\}** - define the zoom level (Z)

**\{TileCol\}** - define the column (X)

**\{TileRow\}** - define the row (Y)

Final request example:
`<RASTER_SERVING_SERVICE_URL>/wmts/bluemarble-1.0-OrthophotoHistory/newGrids/2/0/2.png?token=<TOKEN>`
Will bring a requested tile image

:::danger
**Do not change** the `/{TileMatrixSet}/{TileMatrix}/{TileCol}/{TileRow}.png` with custom values while consuming in applications - see examples below.
:::

## GetTile
In response to a **GetTile** KVP request, or under a resource-oriented style, a Tile resource that complies with the requested parameters would be returned. A correctly formulated request will bring a tile requested image.

```
GET request

<RASTER_SERVING_SERVICE_URL>/service?
SERVICE=WMTS&
REQUEST=GetTile&
VERSION=1.0.0&
LAYER=<LAYER_IDENTIFIER>&
STYLE=<LAYER_STYLE>&
FORMAT=<LAYER_FORMAT>&
TILEMATRIXSET=<LAYER_TILE_MATRIX_SET>&
TILEMATRIX=2&
TILEROW=0&
TILECOL=2&
token=<TOKEN>
```

Take `LAYER` from the catalog link's `name` attribute, and `STYLE`, `FORMAT` and `TILEMATRIXSET` from GetCapabilities.
