const width = 960;
const height = 500;

const titleSpace = 40;  // leaving room for title

const projection = d3.geoEqualEarth()
  .fitExtent([[0, titleSpace], [width, height]], { type: "Sphere" });
const path = d3.geoPath(projection);

const svg = d3.select("#map")
  .append("svg")
  .attr("viewBox", [0, 0, width, height]);

// zoom
const g = svg.append("g");

// title stays even when zoomed in
svg.append("rect")
  .attr("width", width)
  .attr("height", titleSpace)
  .attr("fill", "white");

svg.append("text")
  .attr("x", 10)
  .attr("y", 26)
  .attr("font-size", 24)
  .attr("font-weight", "bold")
  .attr("fill", "#1d3f6e")
  .text("Ski resorts around the world, colored by world rank");

// button to resent zoom
const resetButton = d3.select("#map").append("button").text("Reset zoom");
d3.select("#map").append("div").text("Scroll to zoom, drag to move around, hover a dot for details.");

// hover feature
const tooltip = d3.select("body").append("div")
  .style("position", "fixed")
  .style("pointer-events", "none")
  .style("background", "white")
  .style("border", "1px solid #999")
  .style("padding", "4px 8px")
  .style("font-size", "13px")
  .style("display", "none");

Promise.all([
  d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json"),
  d3.csv("ski-resorts.csv")
]).then(([world, resorts]) => {

  // clean
  resorts.forEach(d => {
    const match = d.location_coordinate.match(/'lat': '([-\d.]+)', 'long': '([-\d.]+)'/);
    const [x, y] = projection([+match[2], +match[1]]);
    d.x = x;
    d.y = y;
    d.elev = +d.elevation_top_m;
    d.rank = +d.rank;
  });

  resorts.sort((a, b) => b.rank - a.rank);

  // set mono color scale
  const maxRank = d3.max(resorts, d => d.rank);
  const color = d3.scaleLinear()
    .domain([1, maxRank])
    .range(["#08306b", "#bcd7ec"]);

  // map template
  g.append("path")
    .attr("d", path({ type: "Sphere" }))
    .attr("fill", "#e8f1f8")
    .attr("stroke", "#999");

  g.append("path")
    .attr("d", path(topojson.feature(world, world.objects.land)))
    .attr("fill", "#ccc");

  // dot for each resort
  const dots = g.append("g")
    .selectAll("circle")
    .data(resorts)
    .join("circle")
    .attr("cx", d => d.x)
    .attr("cy", d => d.y)
    .attr("r", 2.5)
    .attr("fill", d => color(d.rank))
    .on("mouseover", (event, d) => {
      tooltip.style("display", "block")
        .html(`<b>#${d.rank} ${d.name}</b><br>${d.location_country}<br>${d.elev} m`);
    })
    .on("mousemove", (event) => {
      tooltip.style("left", event.clientX + 12 + "px")
        .style("top", event.clientY + 12 + "px");
    })
    .on("mouseout", () => tooltip.style("display", "none"));

  // legend
  const legendWidth = 200;

  const gradient = svg.append("defs")
    .append("linearGradient")
    .attr("id", "legend-gradient");

  gradient.append("stop").attr("offset", "0%").attr("stop-color", color(1));
  gradient.append("stop").attr("offset", "100%").attr("stop-color", color(maxRank));

  const legend = svg.append("g").attr("transform", `translate(20, ${height - 60})`);

  legend.append("text").attr("y", -8).attr("font-size", 12).text("World rank (1 = best)");

  legend.append("rect")
    .attr("width", legendWidth)
    .attr("height", 12)
    .attr("fill", "url(#legend-gradient)");

  const legendScale = d3.scaleLinear().domain([1, maxRank]).range([0, legendWidth]);
  legend.append("g")
    .attr("transform", "translate(0, 12)")
    .call(d3.axisBottom(legendScale).ticks(4));

  // zoom
  const zoom = d3.zoom()
    .scaleExtent([1, 12])
    .translateExtent([[0, 0], [width, height]])
    .on("zoom", (event) => {
      g.attr("transform", event.transform);
      dots.attr("r", 2.5 / event.transform.k);  // dots stay small when zoomed in
    });

  svg.call(zoom);
  resetButton.on("click", () => svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity));
});
