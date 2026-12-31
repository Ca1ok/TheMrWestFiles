// Real road details for Greater Melbourne (south-east + CBD): parking lots, bridges, signals, lanes.
// Run at https://overpass-turbo.eu then Export > raw data. Data (c) OpenStreetMap contributors, ODbL.
[out:json][timeout:900][maxsize:1073741824][bbox:-38.12,144.90,-37.75,145.45];
(
  nwr["amenity"="parking"];
  way["service"="parking_aisle"];
  way["highway"]["bridge"];
  way["highway"]["tunnel"];
  way["highway"]["lanes"];
  way["highway"]["turn:lanes"];
  way["junction"="roundabout"];
  node["highway"~"^(traffic_signals|stop|give_way|turning_circle|turning_loop|crossing|mini_roundabout)$"];
);
out geom;
