/* REALWORLD - westnida-bld - building footprints of the BETA map. EMPTY: they will be imported from the export's buildings.geojson. */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else root.RWWestnidaBld = factory(); })(typeof self !== 'undefined' ? self : this, function(){ return { rects: [], polys: [], urban: null }; });
