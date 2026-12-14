// Vis 1: ski resorts on three regional maps, with a Top-N filter and resort search

const DOT = 3.5;
const FILTERS = [["All", Infinity], ["Top 1000", 1000], ["Top 500", 500], ["Top 100", 100]];
const MAP_OF = {
  USA: "na", Canada: "na", Japan: "jp",
  Austria: "eu", Switzerland: "eu", France: "eu", Italy: "eu", Germany: "eu",
  Spain: "eu", Andorra: "eu", Norway: "eu", Sweden: "eu", Finland: "eu",
};
const MAPS = [
  { key: "eu", title: "Europe", width: 740, height: 650,
    projection: d3.geoConicEqualArea().parallels([40, 65]).rotate([-12, 0]) },
  { key: "na", title: "North America", width: 640, height: 320,
    projection: d3.geoConicEqualArea().parallels([29.5, 45.5]).rotate([100, 0]) },
  { key: "jp", title: "Japan", width: 640, height: 320, projection: d3.geoMercator() },
];

let topN = Infinity, found = null, maxRank, color;

// ---------- page elements ----------
const root = d3.select("#map");
const controls = root.append("div").attr("class", "map-controls");

const filter = controls.append("div").attr("class", "map-filter");
filter.append("span").attr("class", "map-label").text("Show:");
const filterButtons = filter.selectAll("button").data(FILTERS).join("button").text(d => d[0]);

const search = controls.append("div").attr("class", "map-search");
search.append("span").attr("class", "map-label").text("Find a resort:");
const searchInput = search.append("input").attr("list", "resort-names").attr("placeholder", "e.g. Zermatt");
const names = search.append("datalist").attr("id", "resort-names");
const clearButton = search.append("button").attr("class", "secondary").text("Clear");

const legend = controls.append("svg").attr("class", "map-legend").attr("viewBox", "0 0 230 40");
const resetButton = controls.append("button").attr("class", "map-reset").text("Reset zoom");

const statusRow = root.append("div").attr("class", "map-status-row");
const status = statusRow.append("span");
const message = statusRow.append("span");

root.append("p").attr("class", "instructions").text(
  "Use Show to keep only the best-ranked resorts, or type a resort name to find it. " +
  "Drag to move, double-click or pinch to zoom, and hover over a dot for details.");
root.append("div").attr("class", "map-title").text("Ski resorts by region, colored by world rank");
const grid = root.append("div").attr("class", "map-grid");

const tooltip = d3.select("body").append("div")
  .style("position", "fixed").style("pointer-events", "none").style("display", "none")
  .style("background", "white").style("border", "1px solid #999")
  .style("padding", "4px 8px").style("font-size", "13px");

// ---------- load data and draw ----------
Promise.all([
  d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json"),
  d3.csv("ski-resorts.csv"),
]).then(([world, resorts]) => {
  resorts.forEach(d => {
    const m = d.location_coordinate.match(/'lat': '([-\d.]+)', 'long': '([-\d.]+)'/);
    d.lat = +m[1];
    d.lon = +m[2];
    d.rank = +d.rank;
    d.map = MAP_OF[d.location_country];
  });
  resorts = resorts.filter(d => d.map).sort((a, b) => b.rank - a.rank);   // best ranked drawn on top
  maxRank = d3.max(resorts, d => d.rank);

  const countries = topojson.feature(world, world.objects.countries);
  const borders = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);
  names.selectAll("option").data(resorts).join("option").attr("value", d => d.name);

  MAPS.forEach(m => {
    const data = resorts.filter(d => d.map === m.key);
    m.projection.fitExtent([[24, 24], [m.width - 24, m.height - 24]],
      { type: "MultiPoint", coordinates: data.map(d => [d.lon, d.lat]) });
    const path = d3.geoPath(m.projection);
    data.forEach(d => { [d.x, d.y] = m.projection([d.lon, d.lat]); });

    const panel = grid.append("div").attr("class", `map-panel map-panel-${m.key}`);
    panel.append("div").attr("class", "map-panel-title").text(m.title);
    m.hint = panel.append("div").attr("class", "map-hint").text("Hold Ctrl (⌘) and scroll to zoom");
    m.svg = panel.append("svg").attr("viewBox", [0, 0, m.width, m.height]);
    m.g = m.svg.append("g");

    m.g.append("rect").attr("x", -m.width).attr("y", -m.height)
      .attr("width", 3 * m.width).attr("height", 3 * m.height).attr("fill", "#e8f1f8");
    m.g.append("path").attr("d", path(countries)).attr("fill", "#d9d9d9");
    m.g.append("path").attr("d", path(borders)).attr("fill", "none")
      .attr("stroke", "white").attr("vector-effect", "non-scaling-stroke");

    m.dots = m.g.append("g").selectAll("circle").data(data).join("circle")
      .attr("cx", d => d.x).attr("cy", d => d.y)
      .attr("stroke", "#08306b").attr("stroke-opacity", 0.35)
      .on("mouseover", (e, d) => tooltip.style("display", "block")
        .html(`<b>#${d.rank} ${d.name}</b><br>${d.location_country}<br>${d.elevation_top_m} m`))
      .on("mousemove", e => tooltip.style("left", e.clientX + 12 + "px").style("top", e.clientY + 12 + "px"))
      .on("mouseout", () => tooltip.style("display", "none"));
    m.ring = m.g.append("g").attr("pointer-events", "none");

    // plain scrolling scrolls the page; Ctrl/⌘ + scroll (or a trackpad pinch) zooms
    m.k = 1;
    m.zoom = d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [m.width, m.height]])
      .filter(e => e.type === "wheel" ? e.ctrlKey || e.metaKey : !e.button)
      .on("zoom", e => { m.k = e.transform.k; m.g.attr("transform", e.transform); resize(); });
    m.svg.call(m.zoom).on("wheel.hint", e => {
      if (e.ctrlKey || e.metaKey) return;
      m.hint.classed("visible", true);
      clearTimeout(m.timer);
      m.timer = setTimeout(() => m.hint.classed("visible", false), 1200);
    });
  });

  filterButtons.on("click", (e, d) => { topN = d[1]; update(); });
  searchInput.on("change", () => find(searchInput.property("value"), resorts));
  clearButton.on("click", () => { searchInput.property("value", ""); found = null; message.text(""); update(); });
  resetButton.on("click", () => MAPS.forEach(m => m.svg.transition().call(m.zoom.transform, d3.zoomIdentity)));
  new ResizeObserver(resize).observe(grid.node());
  update();
});

// ---------- updates ----------
// keep dots the same size on screen, whatever the panel size or zoom level
function resize() {
  MAPS.forEach(m => {
    if (!m.svg) return;
    const box = m.svg.node().getBoundingClientRect();
    m.px = Math.max(m.width / box.width, m.height / box.height) / m.k;
    m.dots.attr("r", DOT * m.px).attr("stroke-width", 0.5 * m.px);
    drawRing(m);
  });
}

function update() {
  const n = Math.min(topN, maxRank);
  color = d3.scaleLinear().domain([1, n]).range(["#08306b", "#bcd7ec"]).clamp(true);
  filterButtons.classed("active", d => d[1] === topN);
  MAPS.forEach(m => m.dots.attr("fill", d => color(d.rank))
    .attr("display", d => d.rank <= n || d === found ? null : "none"));
  status.text(topN === Infinity ? "Showing all resorts" : `Showing the top ${n} resorts in the world`);
  if (found) message.text(`#${found.rank} on the ${MAPS.find(m => m.key === found.map).title} map`);
  drawLegend(n);
  resize();
}

function drawLegend(n) {
  legend.selectAll("*").remove();
  const gradient = legend.append("defs").append("linearGradient").attr("id", "map-gradient");
  gradient.append("stop").attr("offset", "0%").attr("stop-color", color(1));
  gradient.append("stop").attr("offset", "100%").attr("stop-color", color(n));
  const g = legend.append("g").attr("transform", "translate(6, 12)");
  g.append("text").attr("y", -3).attr("font-size", 11).text("World rank (1 = best)");
  g.append("rect").attr("width", 180).attr("height", 10).attr("fill", "url(#map-gradient)");
  g.append("g").attr("transform", "translate(0, 10)")
    .call(d3.axisBottom(d3.scaleLinear().domain([1, n]).range([0, 180])).ticks(4, ",d"))
    .call(a => a.select(".domain").remove());
}

function drawRing(m) {
  const items = found && found.map === m.key ? [found] : [];
  m.ring.selectAll("circle").data(items).join("circle")
    .attr("cx", d => d.x).attr("cy", d => d.y).attr("r", 10 * m.px)
    .attr("fill", "none").attr("stroke", "black").attr("stroke-width", 2.5 * m.px);
  m.ring.selectAll("text").data(items).join("text")
    .attr("x", d => d.x + 14 * m.px).attr("y", d => d.y + 4 * m.px)
    .attr("font-size", 14 * m.px).attr("font-weight", 700)
    .attr("stroke", "white").attr("stroke-width", 3 * m.px).attr("paint-order", "stroke")
    .text(d => `#${d.rank} ${d.name}`);
}

function find(query, resorts) {
  const q = query.trim().toLowerCase();
  found = resorts.find(d => d.name.toLowerCase() === q) ||
    resorts.filter(d => d.name.toLowerCase().includes(q)).sort((a, b) => a.rank - b.rank)[0];
  if (!q || !found) { found = null; message.text(q ? "No resort found" : ""); update(); return; }
  searchInput.property("value", found.name);
  update();
  const m = MAPS.find(m => m.key === found.map);
  m.svg.transition().duration(750).call(m.zoom.transform,
    d3.zoomIdentity.translate(m.width / 2, m.height / 2).scale(4).translate(-found.x, -found.y));
}