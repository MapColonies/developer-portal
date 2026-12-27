# Changelog

## [3.6.0](https://github.com/MapColonies/developer-portal/compare/v3.5.0...v3.6.0) (2026-12-27)


### Features

* **azimuth:** add the AzimuthAI chat widget, off unless enabled (MAPCO-12494) ([#179](https://github.com/MapColonies/developer-portal/issues/179)) ([833f844](https://github.com/MapColonies/developer-portal/commit/833f8447850a1b7b10d357a7f822d213392c35e5))
* **azimuth:** publish azimuth-corpus.json from the portal build (MAPCO-12491) ([#178](https://github.com/MapColonies/developer-portal/issues/178)) ([1b2e1d1](https://github.com/MapColonies/developer-portal/commit/1b2e1d17b4c789a36d62f34f5765459e19b900ef))

## [3.5.0](https://github.com/MapColonies/developer-portal/compare/v3.4.2...v3.5.0) (2026-11-18)


### Features

* new portal look and pricing page with per-domain limits ([#175](https://github.com/MapColonies/developer-portal/issues/175)) ([e2459b4](https://github.com/MapColonies/developer-portal/commit/e2459b4bf51594cbcf81d6cf1aa514354c719f44))


### Bug Fixes

* use environment variables for site URL configuration ([#170](https://github.com/MapColonies/developer-portal/issues/170)) ([e383aed](https://github.com/MapColonies/developer-portal/commit/e383aed33c0f6834e81b0cac6ea33631b0dab5a7))


### Documentation

* **3d:** added mentions of productSubType and update productTypes enum (MAPCO-10808) ([#168](https://github.com/MapColonies/developer-portal/issues/168)) ([a1639dc](https://github.com/MapColonies/developer-portal/commit/a1639dc403acaed0d3bf5edea4690dc5835f0a51))
* apply the site placeholder and token conventions ([#172](https://github.com/MapColonies/developer-portal/issues/172)) ([9d1fa5f](https://github.com/MapColonies/developer-portal/commit/9d1fa5f992aca57928dd949decdc9ba92eca8b21))
* **dem:** add elevation obligations ([#169](https://github.com/MapColonies/developer-portal/issues/169)) ([054d2f5](https://github.com/MapColonies/developer-portal/commit/054d2f5c793b77d82423f575a9a3c235f5690682))
* **dem:** document elevation errors and sync its OpenAPI ([#174](https://github.com/MapColonies/developer-portal/issues/174)) ([1292de4](https://github.com/MapColonies/developer-portal/commit/1292de42b49b4f7309d1d13b5f3d5623a1bd1d33))
* fix broken links and anchors ([#173](https://github.com/MapColonies/developer-portal/issues/173)) ([2ce6ced](https://github.com/MapColonies/developer-portal/commit/2ce6ceddc08a73fbaf4c21fe1ca2eba8961b9f82))
* **obligations:** add geocoding feedback ([#166](https://github.com/MapColonies/developer-portal/issues/166)) ([abca98e](https://github.com/MapColonies/developer-portal/commit/abca98e6993d6a9857677acd14f557f3a51f8221))

## [3.4.2](https://github.com/MapColonies/developer-portal/compare/v3.4.1...v3.4.2) (2025-07-21)


### Documentation

* added intial docs for terrain provider ([#159](https://github.com/MapColonies/developer-portal/issues/159)) ([923480a](https://github.com/MapColonies/developer-portal/commit/923480ae3e51e9ff63317c29a684c9a47a6e9aea))
* **raster tiling scheme:** display accurate pixel size in degrees ([#158](https://github.com/MapColonies/developer-portal/issues/158)) ([37e7b82](https://github.com/MapColonies/developer-portal/commit/37e7b824d383ed29cc5cda1e028e4fa3ccfab2a3))

## [3.4.1](https://github.com/MapColonies/developer-portal/compare/v3.4.0...v3.4.1) (2025-03-04)


### Documentation

* **obligations:** move pagination from recommendations ([#153](https://github.com/MapColonies/developer-portal/issues/153)) ([d287ff1](https://github.com/MapColonies/developer-portal/commit/d287ff1ff8913bdcc141729a9260a63e7037f251))

## [3.4.0](https://github.com/MapColonies/developer-portal/compare/v3.3.0...v3.4.0) (2025-03-04)


### Features

* add link to yahalom app in navigation bar ([#117](https://github.com/MapColonies/developer-portal/issues/117)) ([148ca94](https://github.com/MapColonies/developer-portal/commit/148ca940f3fcee9dd4fd70f58f70d1fa9c020404))


### Bug Fixes

* **auth:** information about service token support ([#138](https://github.com/MapColonies/developer-portal/issues/138)) ([dca7f0d](https://github.com/MapColonies/developer-portal/commit/dca7f0dce83ac297595c051854766b98e170baf4))
* tiling scheme 2x1 ([#146](https://github.com/MapColonies/developer-portal/issues/146)) ([cf9b735](https://github.com/MapColonies/developer-portal/commit/cf9b7357de544cf0c4f37e50be7504a98b32bbff))


### Code Refactoring

* rename polygon parts to layer parts ([#145](https://github.com/MapColonies/developer-portal/issues/145)) ([4aaeace](https://github.com/MapColonies/developer-portal/commit/4aaeace484c29350d4fb7ada363f660ddeecda29))


### Documentation

* **3D:** update getting started guide (MAPCO-5461) ([#151](https://github.com/MapColonies/developer-portal/issues/151)) ([830a670](https://github.com/MapColonies/developer-portal/commit/830a670ace2643239ac5e652743840e7f379d86a))
* **knowledge-base:** add best practices page ([#143](https://github.com/MapColonies/developer-portal/issues/143)) ([67c33a7](https://github.com/MapColonies/developer-portal/commit/67c33a7ef9ffcb3c8dc0382cc77906b2fa6fa436))
* **layer-parts:** added resultType (get features count) explanation (MAPCO-6191) ([#142](https://github.com/MapColonies/developer-portal/issues/142)) ([e1d579a](https://github.com/MapColonies/developer-portal/commit/e1d579a1b51219fa64acfab135df13658a775e89))
* **raster:** update getting started guide ([#144](https://github.com/MapColonies/developer-portal/issues/144)) ([ffa48f0](https://github.com/MapColonies/developer-portal/commit/ffa48f076edd565d2771310689131f801995e117))

## [3.3.0](https://github.com/MapColonies/developer-portal/compare/v3.2.3...v3.3.0) (2024-11-21)


### Features

* add map components documentation ([#97](https://github.com/MapColonies/developer-portal/issues/97)) ([55de8fd](https://github.com/MapColonies/developer-portal/commit/55de8fd7c60d32ca78dcd42faceacdcb57f07b79))


### Documentation

* **geocoding:** update openapi ([#135](https://github.com/MapColonies/developer-portal/issues/135)) ([605809b](https://github.com/MapColonies/developer-portal/commit/605809b1c42486dde71375c1a6d218deef0ac687))

## [3.2.3](https://github.com/MapColonies/developer-portal/compare/v3.2.2...v3.2.3) (2024-11-17)


### Documentation

* add user-id to feedback API request ([#126](https://github.com/MapColonies/developer-portal/issues/126)) ([964cf7e](https://github.com/MapColonies/developer-portal/commit/964cf7e3103b1ecc6560b872ec119a10b61a18a5))

## [3.2.2](https://github.com/MapColonies/developer-portal/compare/v3.2.1...v3.2.2) (2024-11-14)


### Documentation

* update bbox in geocoding responses ([#122](https://github.com/MapColonies/developer-portal/issues/122)) ([66ee15b](https://github.com/MapColonies/developer-portal/commit/66ee15b2a4a4be060916b07dc9b11a2b7acd0175))
* updated PolygonParts examples and profile(MAPCO-5170) ([#121](https://github.com/MapColonies/developer-portal/issues/121)) ([7532e4b](https://github.com/MapColonies/developer-portal/commit/7532e4b508879981977a4498b3459f03dab38685))

## [3.2.1](https://github.com/MapColonies/developer-portal/compare/v3.2.0...v3.2.1) (2024-11-08)


### Bug Fixes

* changed chosen_response_id to chosen_result_id ([#118](https://github.com/MapColonies/developer-portal/issues/118)) ([f5d19f2](https://github.com/MapColonies/developer-portal/commit/f5d19f2f29a326d8c86ef8ff667b44af2441ed91))
* links scheme field ([#115](https://github.com/MapColonies/developer-portal/issues/115)) ([4a63856](https://github.com/MapColonies/developer-portal/commit/4a6385648eee16f87f5ba5c6e18ed5d369eedf37))

## [3.2.0](https://github.com/MapColonies/developer-portal/compare/v3.1.0...v3.2.0) (2024-10-27)


### Features

* geocoding feedback api documentation ([#100](https://github.com/MapColonies/developer-portal/issues/100)) ([9763046](https://github.com/MapColonies/developer-portal/commit/976304640123638b625ccd05d59c88822f5b7e7c))
* upgrade to docusaurus v3 ([#99](https://github.com/MapColonies/developer-portal/issues/99)) ([bab9959](https://github.com/MapColonies/developer-portal/commit/bab99593991de4ed59929d33207c302bd791fb59))


### Bug Fixes

* broken links ([#106](https://github.com/MapColonies/developer-portal/issues/106)) ([b65d427](https://github.com/MapColonies/developer-portal/commit/b65d427a1c693e391ffdd1e7aa73954206f3fa7a))
* changed demo image ([#101](https://github.com/MapColonies/developer-portal/issues/101)) ([df83f8b](https://github.com/MapColonies/developer-portal/commit/df83f8bc1500cdb41a2706820e601a988081593e))
* geocoding's response examples in MGRS shape and conversions ([#107](https://github.com/MapColonies/developer-portal/issues/107)) ([ba9be26](https://github.com/MapColonies/developer-portal/commit/ba9be2657dbab2246db47c8c815e5d6e85dfcd6c))
* **geocoding/openapi:** updated openapi to latest ([#105](https://github.com/MapColonies/developer-portal/issues/105)) ([3906ec5](https://github.com/MapColonies/developer-portal/commit/3906ec50dc6a0b39b6867589518ff7110da2f9de))
