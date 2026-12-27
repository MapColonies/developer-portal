---
id: 3d-profile-v2-1
slug: catalog-profile-v2-1
description: v2 Profile
title: Profile v2
tags:
  - 3D
  - catalog
  - wfs
  - v2
---

# 3D Catalog Profile Information

1. **typename** = `mc:MC3DRecord`
2. **main_namespace** = `http://schema.mapcolonies.com/3d`
3. The **3D** sub-system Catalog profile fields with information of each of them:

#### Changes from previous profile:
- Sources: the client sends productType, productSubType, description, keywords, classification and region; `Product.shp` gives the footprint, the product attributes and the summary of its parts; `ShapeMetadata.shp` gives the parts, one row per part.
- Renamed: `mc:SRS` → `mc:srsId`, `mc:SRSName` → `mc:srsName`, `mc:maxHorizontalAccuracyCE90` → `mc:maxAbsoluteAccuracyCEP90`, `mc:accuracyLE90` → `mc:maxAbsoluteAccuracyLEP90`.
- Added: `mc:minResolutionMeter`, `mc:maxResolutionMeter`, `mc:maxAbsoluteAccuracySEP90`, `mc:maxRelativeAccuracyCEP90`, `mc:maxRelativeAccuracyLEP90`, `mc:maxRelativeAccuracySEP90`, `mc:description`, `mc:keywords`, `mc:productionTimeUTC`, `mc:tilesVersion`.
- Removed: `mc:productBBox`, `mc:productSource`, `mc:creationDateUTC`, `mc:updateDateUTC`.
- `mc:productStatus` adds `BEING_DELETED`.
- Every model has its parts in a WFS layer, see [3D Parts (WFS)](#3d-parts-wfs).

| **PYCSW Queryable/XML <br/> Element Name** | **Type** | **Description** |
| ----------- | ----------- | ----------- |
| mc:id | text | unique internal catalog item id (uuid) <br/> AUTO_GENERATED |
| mc:productId | text | unique external product id, from the `Product.shp` `prodID` attribute (every part has the same `prodID`) <br/> with `mc:productVersion` it links the record to its parts <br/> pattern: starts with a letter, then letters, numbers and underscores (max 37 characters) |
| mc:productName | text | the product name, unique in the catalog <br/> from the `Product.shp` `prodName` attribute <br/> maxLength: 120 |
| mc:productVersion | int | the product version <br/> AUTO_GENERATED: ***1*** on a new ingestion |
| mc:productType | enum  | **Valid Values**: <br/> 3DPhotoRealistic / 3DPhotoRealisticBest / 3DSemantic / 3DSemanticMesh / QuantizedMeshDTMBest / QuantizedMeshDSMBest / 3DPointCloud <br/> default: 3DPhotoRealistic |
| mc:productSubType | text | additional classification of the product that provides a more specific description within the selected productType <br/> optional |
| mc:description | text | the product description <br/> inserted by the client <br/> optional |
| mc:keywords | text | key words relevant for the product <br/> inserted by the client <br/> optional |
| mc:links | text | available links for current product CSW Links <br /> structure of links in the format ***name,description,protocol,url[^„,[^„,]]*** <br/> AUTO_GENERATED |
| mc:imagingTimeBeginUTC | date | start imaging date of raw product (UTC) <br/> from the `Product.shp` `dateStart` attribute (the earliest `dateStart` of the parts) <br/> **not later than "mc:imagingTimeEndUTC"** |
| mc:imagingTimeEndUTC | date | end imaging date of raw product (UTC) <br/> from the `Product.shp` `dateEnd` attribute (the latest `dateEnd` of the parts) <br/> **not earlier than "mc:imagingTimeBeginUTC" and not in the future** |
| mc:minResolutionMeter | double | the minimum resolution of the product in meters <br/> from the `Product.shp` `minResM` attribute (the minimum of the parts) <br/> double unsigned valid: **0.01 to 8000** (not more than max res) |
| mc:maxResolutionMeter | double | the maximum resolution of the product in meters <br/> from the `Product.shp` `maxResM` attribute (the maximum of the parts) <br/> double unsigned valid: **0.01 to 8000** (not less than min res) |
| mc:maxAbsoluteAccuracyCEP90 | double | CEP90 maximum absolute horizontal plane accuracy in meters <br/> from the `Product.shp` `absCep90` attribute <br/> double unsigned valid: **0 to 999** |
| mc:maxAbsoluteAccuracyLEP90 | double | LEP90 maximum absolute vertical accuracy in meters <br/> from the `Product.shp` `absLep90` attribute (the maximum of the parts) <br/> double unsigned valid: **0 to 999** |
| mc:maxAbsoluteAccuracySEP90 | double | SEP90 maximum absolute spherical accuracy in meters <br/> from the `Product.shp` `absSep90` attribute (the maximum of the parts) <br/> double unsigned valid: **0 to 999** <br/> optional |
| mc:maxRelativeAccuracyCEP90 | double | CEP90 maximum relative horizontal plane accuracy in meters <br/> from the `Product.shp` `relCep90` attribute (the maximum of the parts) <br/> double unsigned valid: **0 to 999** <br/> optional |
| mc:maxRelativeAccuracyLEP90 | double | LEP90 maximum relative vertical accuracy in meters <br/> from the `Product.shp` `relLep90` attribute (the maximum of the parts) <br/> double unsigned valid: **0 to 999** <br/> optional |
| mc:maxRelativeAccuracySEP90 | double | SEP90 maximum relative spherical accuracy in meters <br/> from the `Product.shp` `relSep90` attribute (the maximum of the parts) <br/> double unsigned valid: **0 to 999** <br/> optional |
| mc:sensors | text | list of sensors used as a source for the product <br/> from the `Product.shp` `sensors` attribute, each sensor once <br/> comma separated list |
| mc:footprint | geojson | geographical delineation of the product / model trace <br/> the outer polygon of `Product.shp` <br/> longitude: **-180 to 180**, latitude: **-90 to 90** |
| mc:tilesVersion | text | the 3D Tiles version of the model <br/> the `asset.version` of its `tileset.json` <br/> valid: a version of **1.0** or above, ex: 1.0, 1.1 |
| mc:srsId | text | reference System ID (EPSG code) <br/> from the `Product.shp` `srsId` attribute <br /> ex: 4326 |
| mc:srsName | text | name of reference system <br/> from the `Product.shp` `srsName` attribute |
| mc:region | text | sector / countries <br/> the client regions together with the `countries` of all the parts <br/> comma separated list |
| mc:classification | text | product classification / confidentiality <br /> inserted by the client, a number between **0 and 100** that is one of the classification lookup-table values |
| mc:producerName | text | manufacturer / organization that produced / supplied the product <br/> from the `Product.shp` `producer` attribute |
| mc:productionSystem | text | the production system <br/> from the `Product.shp` `prodSys` attribute |
| mc:productionSystemVersion | text | the version of the production system <br/> from the `Product.shp` `prodVer` attribute <br/> maxLength: 20 |
| mc:productionTimeUTC | date | the production time of the product (UTC) <br/> from the `Product.shp` `prodDate` attribute |
| mc:productStatus | enum | Status of the product <br /> **Valid values**:  PUBLISHED / UNPUBLISHED / BEING_DELETED <br /> default: ***UNPUBLISHED***|
| mc:type | enum | type of the catalog <br /> **Valid values**: RECORD_3D <br /> default: ***RECORD_3D***|
| mc:insertDate | date | the date when item was added to catalog <br/>  <br/> AUTO_GENERATED: ***CURRENT_TIME*** |
| ows:BoundingBox | wkt | currently stored footprint in wkt format <br/> AUTO_GENERATED |

## 3D Parts (WFS)

Every 3D model is made of parts. Each part is one feature (a Polygon or a MultiPolygon) of the model's `ShapeMetadata.shp` shapefile, with the metadata of that area.

1. **layer name** = `parts_<productId>_v<productVersion>`, one layer per product version
2. **geometry** = `footprint`, Polygon or MultiPolygon, EPSG:4326
3. A part belongs to the record with the same `mc:productId` and `mc:productVersion`: every `ShapeMetadata.shp` row must have the `prodID` of `Product.shp`. Each part has its own name, production date and producer; `Product.shp` carries the summary of the parts.
4. The **3D** parts fields with information of each of them:

| **WFS Property Name** | **Type** | **Description** |
| ----------- | ----------- | ----------- |
| product_id | text | the product id of the record <br/> from the ShapeMetadata `prodID` attribute |
| product_version | int | the product version of the record |
| part_id | text | the part id, unique within the product version <br/> from the ShapeMetadata `id` attribute |
| product_name | text | the product name of the part <br/> from the ShapeMetadata `prodName` attribute |
| imaging_time_begin_utc | date | start imaging date of the part (UTC) <br/> from the ShapeMetadata `dateStart` attribute |
| imaging_time_end_utc | date | end imaging date of the part (UTC) <br/> from the ShapeMetadata `dateEnd` attribute <br/> **not earlier than "imaging_time_begin_utc"** |
| min_resolution_meter | double | the minimum resolution of the part in meters <br/> from the ShapeMetadata `minResM` attribute |
| max_resolution_meter | double | the maximum resolution of the part in meters <br/> from the ShapeMetadata `maxResM` attribute |
| absolute_accuracy_CEP90 | double | absolute CEP90 accuracy of the part in meters <br/> from the ShapeMetadata `absCep90` attribute |
| absolute_accuracy_LEP90 | double | absolute LEP90 accuracy of the part in meters <br/> from the ShapeMetadata `absLep90` attribute |
| absolute_accuracy_SEP90 | double | absolute SEP90 accuracy of the part in meters <br/> from the ShapeMetadata `absSep90` attribute <br/> optional |
| relative_accuracy_CEP90 | double | relative CEP90 accuracy of the part in meters <br/> from the ShapeMetadata `relCep90` attribute <br/> optional |
| relative_accuracy_LEP90 | double | relative LEP90 accuracy of the part in meters <br/> from the ShapeMetadata `relLep90` attribute <br/> optional |
| relative_accuracy_SEP90 | double | relative SEP90 accuracy of the part in meters <br/> from the ShapeMetadata `relSep90` attribute <br/> optional |
| sensors | text[] | sensors of the part <br/> from the ShapeMetadata `sensors` attribute (comma separated) |
| countries | text[] | countries of the part <br/> from the ShapeMetadata `countries` attribute (comma separated) |
| cities | text[] | cities of the part <br/> from the ShapeMetadata `cities` attribute (comma separated) <br/> optional |
| production_date | date | the production date of the part <br/> from the ShapeMetadata `prodDate` attribute |
| producer_name | text | the producer of the part <br/> from the ShapeMetadata `producer` attribute |
| inliers_amt | double | inliers amount of the part accuracy measurement <br/> from the ShapeMetadata `inliersAmt` attribute <br/> optional |
| acc_alg | text | algorithm of the part accuracy measurement <br/> from the ShapeMetadata `accAlg` attribute <br/> optional |
| mean | double | mean of the part accuracy measurement <br/> from the ShapeMetadata `mean` attribute <br/> optional |
| std | double | standard deviation of the part accuracy measurement <br/> from the ShapeMetadata `std` attribute <br/> optional |
| footprint | geometry | the Polygon or MultiPolygon of the part <br/> from the ShapeMetadata geometry <br/> must be a valid Polygon or MultiPolygon |
