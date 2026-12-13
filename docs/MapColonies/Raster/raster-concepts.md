---
id: raster-concepts
slug: raster-concepts
title: Concepts
sidebar_position: 3
description: Product types, catalog links, layer identifiers and coordinates in the raster domain
tags:
  - raster
  - concepts
  - catalog
  - wmts
---

# Raster concepts

This page explains the ideas behind the raster services: what kinds of products exist, how a catalog record leads you to the map service, and how coordinates are written. To put them to use, follow [Getting started](/docs/MapColonies/Raster/Guides/raster-getting-started).

This page covers what is specific to MapColonies raster. For general terms such as orthophoto, EPSG, WMTS and CSW, see [Terms & Abbreviations](/docs/KnowledgeBase/terms).

## Why the catalog comes first {#why-the-catalog}

The raster [catalog](/docs/MapColonies/Raster/services/catalog/raster-catalog-service) lists every raster product we serve right now, with its metadata and the links to the services that serve it. Products are added, updated and removed, and links can change at any time. So your application asks the catalog at startup, takes every link from the response, and holds only the IDs of the layers it wants, as configuration. These rules are part of our [obligations](/docs/MapColonies/obligations).

## Products and product types {#product-types}

A raster product is identified by two fields together: `mc:productId` and `mc:productType`. Use both whenever you look a product up.

As the [overview](/docs/MapColonies/Raster/overview) explains, a **discrete layer** covers one geographic region at one resolution, and a **best mosaic** fuses many discrete layers into one continuous map. The product type tells you which you have:

- Types ending in `Best` (`OrthophotoBest`, `RasterMapBest`, `RasterAidBest`, `RasterVectorBest`) are best mosaics. They are what you usually want as a basemap, because they give the most complete coverage.
- The other types (for example `Orthophoto`, `OrthophotoHistory`, `RasterMap`) are discrete layers. Use them when you need one specific product.

The full list of valid values is in the [raster catalog profile](/docs/MapColonies/Raster/services/catalog/raster-catalog-profile-v1).

## Catalog links {#links}

Each record has several `mc:links` elements. The `scheme` attribute says what a link points to, and the element's text is the URL:

| Scheme | Points to |
| --- | --- |
| `WMTS` | WMTS GetCapabilities, RESTful style |
| `WMTS_KVP` | WMTS GetCapabilities, KVP style |
| `WMTS_BASE` | Base URL of the RESTful WMTS tiles |
| `WMS` | WMS GetCapabilities |
| `WMS_BASE` | Base URL of the WMS service |

WMTS is our recommended protocol for raster layers. For when to use which WMTS link, see [Other ways to configure a raster layer](/docs/MapColonies/Raster/Guides/raster-configure-layer#capabilities-link).

## The layer identifier {#layer-identifier}

The map service names each layer with a **layer identifier**. It is the value of the `name` attribute on the record's `mc:links` elements (for example `bluemarble-1-2-Orthophoto`), and it matches the layer's `<ows:Identifier>` in the WMTS GetCapabilities document. Map libraries ask for it as `layer`.

How to read it is shown in [Getting started, Step 3](/docs/MapColonies/Raster/Guides/raster-getting-started#step-3).

## Coordinates and axis order {#axis-order}

All raster coordinates are WGS 84 longitude and latitude in degrees (EPSG:4326), but the catalog writes them in two different orders:

| Field | Order |
| --- | --- |
| `mc:productBBox` | `minLon,minLat,maxLon,maxLat` |
| `mc:footprint` (GeoJSON) | `[lon, lat]` |
| `ows:BoundingBox` | `lat lon` in each corner |

`ows:BoundingBox` follows the OGC rule for EPSG:4326, which puts latitude first. A swapped axis order is a common reason for a layer showing up in the wrong place or not at all, so check which field you read.

## Tile grid {#tile-grid}

Raster tiles use a geographic tile grid (InspireCRS84Quad, named `WorldCRS84` in GetCapabilities) with two 256×256 tiles at zoom level 0, one for each half of the world. Its `TileMatrix` identifiers are zero-padded zoom levels (`00`, `01`, `02` and so on). Map libraries default to Web Mercator with one tile at zoom level 0, so configure them for EPSG:4326 as Getting started shows. The zoom levels and their resolutions are in the [tiling scheme table](/docs/MapColonies/Raster/overview#raster-tiling-scheme-in-detail).
