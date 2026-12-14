// Vis 1: ski resorts on three regional maps (North America, Europe, Japan)
// - shared "Show" filter: All / Top 1000 / Top 500 / Top 100
// - resort search: type a name to highlight and zoom to it
// - drag to pan; Ctrl/Cmd + scroll or double-click to zoom (plain scrolling just scrolls the page)

const MAX_ZOOM = 12;
const DOT_R = 3.5;        // dot radius in screen pixels (stays the same when zoomed)
const TOP_N_OPTIONS = [
  { label: "All", n: Infinity },
  { label: "Top 1000", n: 1000 },
  { label: "Top 500", n: 500 },
  { label: "Top 100", n: 100 },
];

// Which map each country goes on
const REGION_OF = {
  USA: "na", Canada: "na",
  Austria: "eu", Switzerland: "eu", France: "eu", Italy: "eu", Germany: "eu",
  Spain: "eu", Andorra: "eu", Norway: "eu", Sweden: "eu", Finland: "eu",
  Japan: "jp",
};

// One entry per map: size of its drawing area and the projection that suits the region
// Layout (see map.css): Europe on the left, North America and Japan stacked on the right.
// The width/height here are roughly each panel's shape, so the maps fill their panels.
const MAPS = [
  { key: "eu", title: "Europe", width: 740, height: 650,
    projection: () => d3.geoConicEqualArea().parallels([40, 65]).rotate([-12, 0]) },
  { key: "na", title: "North America", width: 640, height: 320,
    projection: () => d3.geoConicEqualArea().parallels([29.5, 45.5]).rotate([100, 0]) },
  { key: "jp", title: "Japan", width: 640, height: 320,
    projection: () => d3.geoMercator() },
];

// ---------------------------------------------------------------------------
// Page structure (everything is built inside <div id="map">)
// ---------------------------------------------------------------------------
const root = d3.select("#map").classed("resort-maps", true);

const controls = root.append("div").attr("class", "map-controls");

const filterGroup = controls.append("div")
  .attr("class", "map-filter")
  .attr("role", "group")
  .attr("aria-label", "Which resorts to show");
filterGroup.append("span").attr("class", "map-label").text("Show:");
const filterButtons = filterGroup.selectAll("button")
  .data(TOP_N_OPTIONS)
  .join("button")
  .attr("type", "button")
  .text(d => d.label);

const searchBox = controls.append("div").attr("class", "map-search");
searchBox.append("label").attr("class", "map-label").attr("for", "resort-search").text("Find a resort:");
const searchInput = searchBox.append("input")
  .attr("id", "resort-search")
  .attr("type", "search")
  .attr("list", "resort-names")
  .attr("placeholder", "e.g. Zermatt")
  .attr("autocomplete", "off");
const datalist = searchBox.append("datalist").attr("id", "resort-names");
const clearButton = searchBox.append("button").attr("type", "button").attr("class", "secondary").text("Clear");

// Legend and reset sit in the same control bar, so everything stays visible above the maps
const legendSvg = controls.append("svg").attr("class", "map-legend").attr("viewBox", "0 0 230 40").attr("width", 230);
const resetButton = controls.append("button").attr("type", "button").attr("class", "map-reset").text("Reset zoom");

const statusRow = root.append("div").attr("class", "map-status-row");
const status = statusRow.append("span").attr("class", "map-status");
const searchMessage = statusRow.append("span").attr("class", "map-search-message").attr("aria-live", "polite");

root.append("p")
  .attr("class", "instructions")
  .text("Use Show to keep only the best-ranked resorts. Try Top 100 to see which areas hold the very best resorts. " +
        "Type a resort name to find it on the map. Drag to move around, hold Ctrl (⌘ on a Mac) and scroll or " +
        "double-click to zoom, and hover over a dot for details.");

root.append("div").attr("class", "map-title").text("Ski resorts by region, colored by world rank");

const grid = root.append("div").attr("class", "map-grid")
  .attr("aria-label", "Ski resorts by region, colored by world rank");

// Tooltip (same as before)
const tooltip = d3.select("body").append("div")
  .attr("class", "map-tooltip")
  .style("position", "fixed")
  .style("pointer-events", "none")
  .style("background", "white")
  .style("border", "1px solid #999")
  .style("padding", "4px 8px")
  .style("font-size", "13px")
  .style("display", "none");

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let topN = Infinity;      // current filter
let highlighted = null;   // resort picked in the search box
let color;                // rank -> color, rescaled when the filter changes
let maxRank;

// ---------------------------------------------------------------------------
// Load data and draw
// ---------------------------------------------------------------------------
Promise.all([
  d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json"),
  d3.csv("ski-resorts.csv"),
]).then(([world, resorts]) => {

  resorts.forEach(d => {
    const match = d.location_coordinate.match(/'lat': '([-\d.]+)', 'long': '([-\d.]+)'/);
    d.lat = +match[1];
    d.lon = +match[2];
    d.elev = +d.elevation_top_m;
    d.rank = +d.rank;
    d.region = REGION_OF[d.location_country];
  });
  resorts = resorts.filter(d => d.region && Number.isFinite(d.lat) && Number.isFinite(d.lon));
  resorts.sort((a, b) => b.rank - a.rank);   // best-ranked drawn last, so on top
  maxRank = d3.max(resorts, d => d.rank);

  const countries = topojson.feature(world, world.objects.countries);
  const borders = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);

  datalist.selectAll("option")
    .data(resorts.slice().sort((a, b) => a.rank - b.rank))
    .join("option")
    .attr("value", d => d.name);

  // Build each regional map
  MAPS.forEach(m => {
    const data = resorts.filter(d => d.region === m.key);

    // Fit the projection to this region's resorts, with some padding
    m.proj = m.projection().fitExtent(
      [[24, 24], [m.width - 24, m.height - 24]],
      { type: "MultiPoint", coordinates: data.map(d => [d.lon, d.lat]) }
    );
    const path = d3.geoPath(m.proj);
    data.forEach(d => { [d.x, d.y] = m.proj([d.lon, d.lat]); });

    const panel = grid.append("div").attr("class", `map-panel map-panel-${m.key}`);
    panel.append("div").attr("class", "map-panel-title").text(m.title);

    m.svg = panel.append("svg")
      .attr("viewBox", [0, 0, m.width, m.height])
      .attr("role", "img")
      .attr("aria-label", `Map of ski resorts in ${m.title}`);

    m.svg.append("rect").attr("width", m.width).attr("height", m.height).attr("fill", "#e8f1f8");
    m.g = m.svg.append("g");

    m.g.append("path").attr("d", path(countries)).attr("fill", "#d9d9d9");
    m.g.append("path").attr("d", path(borders))
      .attr("fill", "none").attr("stroke", "white").attr("stroke-width", 0.8)
      .attr("vector-effect", "non-scaling-stroke");

    m.k = 1;
    m.u = 1;
    m.dots = m.g.append("g")
      .selectAll("circle")
      .data(data)
      .join("circle")
      .attr("cx", d => d.x)
      .attr("cy", d => d.y)
      .attr("r", DOT_R)
      .attr("stroke", "#08306b")
      .attr("stroke-opacity", 0.35)
      .attr("stroke-width", 0.5)
      .on("mouseover", (event, d) => {
        d3.select(event.currentTarget).attr("r", (DOT_R * 1.8 * m.u) / m.k);
        tooltip.style("display", "block")
          .html(`<b>#${d.rank} ${d.name}</b><br>${d.location_country}<br>${d.elev} m`);
      })
      .on("mousemove", (event) => {
        tooltip.style("left", event.clientX + 12 + "px").style("top", event.clientY + 12 + "px");
      })
      .on("mouseout", (event) => {
        d3.select(event.currentTarget).attr("r", (DOT_R * m.u) / m.k);
        tooltip.style("display", "none");
      });

    m.highlightLayer = m.g.append("g").attr("pointer-events", "none");

    // Hint shown when someone scrolls over the map without holding Ctrl/Cmd
    m.hint = panel.append("div").attr("class", "map-hint").text("Hold Ctrl (⌘ on a Mac) and scroll to zoom");

    m.zoom = d3.zoom()
      .scaleExtent([1, MAX_ZOOM])
      .translateExtent([[0, 0], [m.width, m.height]])
      .filter(event => event.type === "wheel" ? (event.ctrlKey || event.metaKey) : !event.button)
      .on("zoom", (event) => {
        m.k = event.transform.k;
        m.g.attr("transform", event.transform);
        sizeMarks(m);
        drawHighlight();
      });
    m.svg.call(m.zoom);

    let hintTimer;
    m.svg.on("wheel.hint", (event) => {
      if (event.ctrlKey || event.metaKey) return;
      m.hint.classed("visible", true);
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => m.hint.classed("visible", false), 1200);
    });
  });

  // Controls
  filterButtons.on("click", (event, d) => { topN = d.n; update(); });

  searchInput.on("change", () => findResort(searchInput.property("value"), resorts));
  searchInput.on("keydown", (event) => {
    if (event.key === "Enter") findResort(searchInput.property("value"), resorts);
  });
  clearButton.on("click", () => {
    searchInput.property("value", "");
    searchMessage.text("");
    highlighted = null;
    update();
  });

  resetButton.on("click", resetZoom);

  // Re-size the dots whenever the panels change size (window resize, layout change)
  const resize = () => MAPS.forEach(m => { m.u = unitOf(m); sizeMarks(m); });
  new ResizeObserver(() => { resize(); drawHighlight(); }).observe(grid.node());
  resize();

  update();
});

// How many map units one screen pixel is in this panel, so dots, rings and labels
// stay the same size on screen no matter how big each panel is drawn.
function unitOf(m) {
  const box = m.svg.node().getBoundingClientRect();
  return Math.max(m.width / box.width, m.height / box.height) || 1;
}

function sizeMarks(m) {
  const s = m.u / m.k;
  m.dots.attr("r", DOT_R * s).attr("stroke-width", 0.5 * s);
}

// ---------------------------------------------------------------------------
// Updating
// ---------------------------------------------------------------------------
function update() {
  const n = Math.min(topN, maxRank);

  // Rescale the colors to the resorts on screen, so Top 100 still shows differences
  color = d3.scaleLinear().domain([1, n]).range(["#08306b", "#bcd7ec"]).clamp(true);

  filterButtons
    .classed("active", d => d.n === topN)
    .attr("aria-pressed", d => d.n === topN);

  let shown = 0;
  MAPS.forEach(m => {
    m.dots
      .attr("display", d => (d.rank <= n || d === highlighted) ? null : "none")
      .attr("fill", d => color(d.rank));
    shown += m.dots.data().filter(d => d.rank <= n).length;
  });

  status.text(topN === Infinity
    ? `Showing all ${d3.format(",")(shown)} resorts`
    : `Showing the top ${d3.format(",")(n)} resorts in the world (${d3.format(",")(shown)} on these maps)`);

  // Message next to the search box (kept up to date when the filter changes)
  if (highlighted) {
    const title = MAPS.find(m => m.key === highlighted.region).title;
    searchMessage.text(highlighted.rank > n
      ? `#${highlighted.rank} on the ${title} map (shown even though it's outside the current filter)`
      : `#${highlighted.rank} on the ${title} map`);
  }

  drawLegend(n);
  drawHighlight();
}

function drawLegend(n) {
  legendSvg.selectAll("*").remove();
  const w = 180;
  const id = "map-legend-gradient";

  const gradient = legendSvg.append("defs").append("linearGradient").attr("id", id);
  gradient.append("stop").attr("offset", "0%").attr("stop-color", color(1));
  gradient.append("stop").attr("offset", "100%").attr("stop-color", color(n));

  const g = legendSvg.append("g").attr("transform", "translate(6, 12)");
  g.append("text").attr("y", -4).attr("font-size", 12).attr("fill", "#1c2530").text("World rank (1 = best)");
  g.append("rect").attr("width", w).attr("height", 10).attr("fill", `url(#${id})`);
  g.append("g")
    .attr("transform", "translate(0, 10)")
    .call(d3.axisBottom(d3.scaleLinear().domain([1, n]).range([0, w])).ticks(4, ",d").tickSizeOuter(0))
    .call(axis => axis.select(".domain").remove());
}

function drawHighlight() {
  MAPS.forEach(m => {
    if (!m.highlightLayer) return;
    const items = highlighted && highlighted.region === m.key ? [highlighted] : [];
    const k = m.k / m.u;

    m.highlightLayer.selectAll("circle")
      .data(items)
      .join("circle")
      .attr("cx", d => d.x)
      .attr("cy", d => d.y)
      .attr("r", 10 / k)
      .attr("fill", "none")
      .attr("stroke", "#c8553d")
      .attr("stroke-width", 2.5 / k);

    m.highlightLayer.selectAll("text")
      .data(items)
      .join("text")
      .attr("x", d => d.x + 14 / k)
      .attr("y", d => d.y + 4 / k)
      .attr("font-size", 14 / k)
      .attr("font-weight", 700)
      .attr("fill", "#1c2530")
      .attr("stroke", "white")
      .attr("stroke-width", 3 / k)
      .attr("paint-order", "stroke")
      .text(d => `#${d.rank} ${d.name}`);
  });
}

function findResort(query, resorts) {
  const q = query.trim().toLowerCase();
  if (!q) return;

  // Exact name first, then the best-ranked resort whose name contains the text
  const match = resorts.find(d => d.name.toLowerCase() === q) ||
    resorts.filter(d => d.name.toLowerCase().includes(q)).sort((a, b) => a.rank - b.rank)[0];

  if (!match) {
    searchMessage.text("No resort found");
    return;
  }

  highlighted = match;
  searchInput.property("value", match.name);
  const m = MAPS.find(m => m.key === match.region);
  update();

  // Zoom that map in on the resort
  const k = 4;
  m.svg.transition().duration(750).call(
    m.zoom.transform,
    d3.zoomIdentity.translate(m.width / 2, m.height / 2).scale(k).translate(-match.x, -match.y)
  );
}

function resetZoom() {
  MAPS.forEach(m => m.svg && m.svg.transition().duration(500).call(m.zoom.transform, d3.zoomIdentity));
}