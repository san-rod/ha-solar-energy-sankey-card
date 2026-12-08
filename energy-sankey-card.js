/*
 * Energy Sankey Card para Home Assistant
 * Solar em cima, casa ao centro, bateria à esquerda, rede em baixo.
 * Faixas com largura proporcional à potência (estilo sankey), animadas no sentido da energia.
 *
 * Convenções internas (depois de aplicar os "invert" da configuração):
 *   solar_power   >= 0
 *   battery_power  > 0 = a descarregar (bateria -> casa), < 0 = a carregar
 *   grid_power     > 0 = a importar da rede, < 0 = a exportar
 */

const VERSION = "1.0.0";

const COLORS = {
  solar: "#FACC15",
  battery: "#4ADE80",
  house: "#60A5FA",
  gridIn: "#A78BFA",
  gridOut: "#2DD4BF",
  idle: "#555555",
  track: "#2a2a2a",
  text: "#f2f2f2",
  muted: "#8f8f8f",
};

const RING = 2 * Math.PI * 34; // anel da bateria
const SOLAR_RING = 2 * Math.PI * 30; // anel do solar
const MIN_KW = 0.01;

class EnergySankeyCard extends HTMLElement {
  setConfig(config) {
    if (!config.grid_power) throw new Error("Falta 'grid_power' na configuração");
    this._config = {
      title: "Energia",
      solar_max: 5,
      scale: 14,
      max_band: 44,
      grid_invert: false,
      battery_invert: false,
      solar_invert: false,
      soc_low: 20,
      soc_mid: 50,
      ...config,
    };
    this._built = false;
    if (this.shadowRoot) this.shadowRoot.innerHTML = "";
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    this._update();
  }

  getCardSize() {
    return 7;
  }

  static getStubConfig() {
    return {
      solar_power: "",
      battery_power: "",
      battery_soc: "",
      grid_power: "",
      solar_max: 5,
    };
  }

  /* ---------- leitura de sensores ---------- */

  _state(id) {
    if (!id || !this._hass) return undefined;
    return this._hass.states[id];
  }

  // devolve kW (converte W -> kW pela unidade do sensor)
  _kw(id, invert) {
    const s = this._state(id);
    if (!s) return null;
    let v = parseFloat(s.state);
    if (isNaN(v)) return null;
    const unit = (s.attributes.unit_of_measurement || "").toLowerCase();
    if (unit === "w") v = v / 1000;
    else if (unit === "mw") v = v * 1000;
    return invert ? -v : v;
  }

  _num(id) {
    const s = this._state(id);
    if (!s) return null;
    const v = parseFloat(s.state);
    return isNaN(v) ? null : v;
  }

  _fmt(v, dec = 2) {
    if (v === null || v === undefined) return "–";
    return v.toFixed(dec).replace(".", ",");
  }

  /* ---------- construção (uma vez) ---------- */

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const c = this._config;
    const band = (id, g) =>
      `<path id="${id}" stroke="url(#${g})" stroke-opacity=".6" fill="none" style="display:none"/>` +
      `<path id="${id}s" class="shine" stroke="#fff" stroke-opacity=".28" stroke-dasharray="4 22" fill="none" style="display:none"/>`;
    const grad = (id, c1, c2, x1, y1, x2, y2) =>
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
      `<stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`;

    const footer = [];
    if (c.energy_today) footer.push(`<div class="stat" data-entity="${c.energy_today}"><span class="lbl">${c.energy_label || "Consumo hoje"}</span><span class="val" id="energy">–</span></div>`);
    if (c.cost_today) footer.push(`<div class="stat" data-entity="${c.cost_today}"><span class="lbl">${c.cost_label || "Custo hoje"}</span><span class="val" id="cost">–</span></div>`);

    this.shadowRoot.innerHTML = `
<style>
  ha-card { padding: 20px 20px 16px; box-sizing: border-box; font-family: Roboto, var(--paper-font-body1_-_font-family), sans-serif; }
  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
  .title { margin: 0; font-size: 18px; font-weight: 500; color: var(--primary-text-color, #e8e8e8); }
  .live { font-size: 12px; color: ${COLORS.muted}; display: flex; align-items: center; gap: 6px; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: ${COLORS.battery}; animation: pulse 2s ease-in-out infinite; }
  svg { display: block; width: 100%; height: auto; }
  .node { cursor: pointer; }
  .shine { animation: shine 1.4s linear infinite; }
  @keyframes shine { from { stroke-dashoffset: 26; } to { stroke-dashoffset: 0; } }
  @keyframes pulse { 50% { opacity: .35; } }
  .foot { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; border-top: 1px solid ${COLORS.track}; padding-top: 14px; margin-top: 4px; }
  .stat { display: flex; flex-direction: column; gap: 2px; cursor: pointer; }
  .lbl { font-size: 12px; color: ${COLORS.muted}; }
  .val { font-size: 17px; color: ${COLORS.text}; }
</style>
<ha-card>
  <div class="head"><h2 class="title">${c.title}</h2><span class="live"><span class="dot"></span>Tempo real</span></div>
  <svg viewBox="0 0 420 390" role="img" aria-label="Fluxo de energia">
    <defs>
      <radialGradient id="glow"><stop offset="0" stop-color="${COLORS.house}" stop-opacity=".28"/><stop offset="1" stop-color="${COLORS.house}" stop-opacity="0"/></radialGradient>
      ${grad("g_sh", COLORS.solar, COLORS.house, 0, 92, 0, 154)}
      ${grad("g_sb", COLORS.solar, COLORS.battery, 0, 92, 0, 162)}
      ${grad("g_bh", COLORS.battery, COLORS.house, 104, 0, 168, 0)}
      ${grad("g_hb", COLORS.house, COLORS.battery, 168, 0, 104, 0)}
      ${grad("g_gh", COLORS.gridIn, COLORS.house, 0, 300, 0, 238)}
      ${grad("g_hg", COLORS.house, COLORS.gridOut, 0, 238, 0, 300)}
    </defs>
    <path d="M210 92 L210 152 M104 196 L166 196 M210 240 L210 300" stroke="#262626" stroke-width="2" fill="none"/>
    ${band("b_sh", "g_sh")}${band("b_sb", "g_sb")}${band("b_bh", "g_bh")}${band("b_hb", "g_hb")}${band("b_gh", "g_gh")}${band("b_hg", "g_hg")}

    <g class="node" data-entity="${c.solar_power || ""}">
      <circle cx="210" cy="62" r="30" fill="#161616" stroke="${COLORS.track}" stroke-width="4"/>
      <circle id="solar_ring" cx="210" cy="62" r="30" fill="none" stroke="${COLORS.solar}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 ${SOLAR_RING}" transform="rotate(-90 210 62)"/>
      <g id="solar_icon" fill="none" stroke="${COLORS.solar}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M197 70 L201 58 L223 58 L219 70 Z M199 64 L221 64 M208 58 L206 70 M215 58 L213 70"/><path d="M204 51 A6 6 0 0 1 216 51 M210 41 L210 43 M201 45 L202.5 46.5 M219 45 L217.5 46.5"/></g>
      <text x="252" y="56" fill="${COLORS.muted}" font-size="13">Solar</text>
      <text id="solar_val" x="252" y="78" fill="${COLORS.text}" font-size="20" font-weight="500">–</text>
      <text id="solar_pct" x="252" y="97" fill="${COLORS.muted}" font-size="12"></text>
    </g>

    <g class="node" data-entity="${c.load_power || ""}">
      <circle cx="210" cy="196" r="64" fill="url(#glow)"/>
      <circle cx="210" cy="196" r="44" fill="#141414" stroke="${COLORS.house}" stroke-width="2"/>
      <g fill="none" stroke="${COLORS.house}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M192 198 L210 182 L228 198 M196 194 L196 214 L224 214 L224 194"/><path d="M212 189 L205 202 L213 202 L208 211" stroke-width="1.8"/></g>
      <text x="268" y="190" fill="${COLORS.muted}" font-size="13">Casa</text>
      <text id="load_val" x="268" y="213" fill="${COLORS.text}" font-size="22" font-weight="500">–</text>
    </g>

    <g class="node" data-entity="${c.battery_soc || c.battery_power || ""}">
      <circle cx="70" cy="196" r="34" fill="#161616" stroke="${COLORS.track}" stroke-width="4"/>
      <circle id="bat_ring" cx="70" cy="196" r="34" fill="none" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 ${RING}" transform="rotate(-90 70 196)"/>
      <rect x="61" y="182" width="18" height="28" rx="3" fill="none" stroke="#cfcfcf" stroke-width="1.6"/><rect x="66" y="178" width="8" height="4" rx="1" fill="#cfcfcf"/>
      <rect id="bat_fill" x="64" y="207" width="12" height="0" rx="1"/>
      <text id="bat_pct" x="70" y="256" font-size="20" font-weight="500" text-anchor="middle">–</text>
      <text id="bat_lbl" x="70" y="276" fill="${COLORS.muted}" font-size="13" text-anchor="middle"></text>
      <text id="bat_val" x="70" y="294" fill="${COLORS.text}" font-size="14" font-weight="500" text-anchor="middle"></text>
    </g>

    <g class="node" data-entity="${c.grid_power}">
      <circle id="grid_circle" cx="210" cy="330" r="30" fill="#161616" stroke-opacity=".6" stroke-width="1.5"/>
      <g id="grid_icon" fill="none" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M202 345 L208 315 L212 315 L218 345 M204 335 L216 335 M205.5 326 L214.5 326 M199 320 L221 320 M206 345 L214 335 M214 345 L206 335"/></g>
      <text id="grid_lbl" x="252" y="324" fill="${COLORS.muted}" font-size="13">Rede</text>
      <text id="grid_val" x="252" y="346" fill="${COLORS.text}" font-size="20" font-weight="500">–</text>
    </g>
  </svg>
  ${footer.length ? `<div class="foot">${footer.join("")}</div>` : ""}
</ha-card>`;

    this.shadowRoot.querySelectorAll("[data-entity]").forEach((el) => {
      const id = el.getAttribute("data-entity");
      if (!id) return;
      el.addEventListener("click", () => {
        const ev = new CustomEvent("hass-more-info", { detail: { entityId: id }, bubbles: true, composed: true });
        this.dispatchEvent(ev);
      });
    });
    this._built = true;
  }

  /* ---------- atualização (a cada mudança de estado) ---------- */

  _setBand(id, d, kw) {
    const a = this.shadowRoot.getElementById(id);
    const b = this.shadowRoot.getElementById(id + "s");
    if (!(kw > MIN_KW)) {
      a.style.display = "none";
      b.style.display = "none";
      return;
    }
    const w = this._width(kw);
    for (const el of [a, b]) {
      if (el.getAttribute("d") !== d) el.setAttribute("d", d);
      el.setAttribute("stroke-width", w.toFixed(1));
      el.style.display = "";
    }
  }

  _width(kw) {
    if (!(kw > MIN_KW)) return 0;
    return Math.max(3, Math.min(kw * this._config.scale, this._config.max_band));
  }

  _update() {
    if (!this._built || !this._hass) return;
    const c = this._config;
    const $ = (id) => this.shadowRoot.getElementById(id);

    const pv = Math.max(0, this._kw(c.solar_power, c.solar_invert) ?? 0);
    const bat = this._kw(c.battery_power, c.battery_invert) ?? 0; // + descarga, - carga
    const grid = this._kw(c.grid_power, c.grid_invert) ?? 0; // + importa, - exporta
    const soc = this._num(c.battery_soc);

    const discharge = Math.max(0, bat);
    const charge = Math.max(0, -bat);
    const gridIn = Math.max(0, grid);
    const gridOut = Math.max(0, -grid);

    let load = this._kw(c.load_power, false);
    if (load === null) load = Math.max(0, pv + discharge + gridIn - charge - gridOut);

    // repartição sankey
    const solarToBat = Math.min(pv, charge);
    const otherToBat = charge - solarToBat; // carga vinda da rede (passa pela casa)
    const solarToHouse = pv - solarToBat; // inclui o excedente que segue para a rede

    // faixas do solar lado a lado
    const wsb = this._width(solarToBat);
    const wsh = this._width(solarToHouse);
    const x0 = 210 - (wsb + wsh) / 2;
    const xb = x0 + wsb / 2;
    const xh = x0 + wsb + wsh / 2;
    this._setBand("b_sb", `M${xb.toFixed(1)} 92 C${xb.toFixed(1)} 140 70 118 70 162`, solarToBat);
    this._setBand("b_sh", `M${xh.toFixed(1)} 92 L${xh.toFixed(1)} 154`, solarToHouse);
    this._setBand("b_bh", "M104 196 L168 196", discharge);
    this._setBand("b_hb", "M168 196 L104 196", otherToBat);
    this._setBand("b_gh", "M210 300 L210 238", gridIn);
    this._setBand("b_hg", "M210 238 L210 300", gridOut);

    // solar
    const solarOn = pv > MIN_KW;
    const frac = Math.min(pv / c.solar_max, 1);
    const ring = $("solar_ring");
    ring.setAttribute("stroke-dasharray", `${(SOLAR_RING * frac).toFixed(1)} ${SOLAR_RING.toFixed(1)}`);
    ring.setAttribute("stroke-opacity", solarOn ? "1" : "0");
    $("solar_icon").setAttribute("stroke", solarOn ? COLORS.solar : COLORS.idle);
    $("solar_val").textContent = c.solar_power ? `${this._fmt(pv)} kW` : "–";
    $("solar_pct").textContent = c.solar_power ? `${Math.round(frac * 100)}% de ${String(c.solar_max).replace(".", ",")} kWp` : "";

    // casa
    $("load_val").textContent = `${this._fmt(load)} kW`;

    // bateria
    const socColor = soc === null ? COLORS.idle : soc < c.soc_low ? "#F87171" : soc < c.soc_mid ? "#FBBF24" : COLORS.battery;
    const socFrac = soc === null ? 0 : Math.max(0, Math.min(soc, 100)) / 100;
    const br = $("bat_ring");
    br.setAttribute("stroke", socColor);
    br.setAttribute("stroke-dasharray", `${(RING * socFrac).toFixed(1)} ${RING.toFixed(1)}`);
    const fill = $("bat_fill");
    fill.setAttribute("y", (207 - 22 * socFrac).toFixed(1));
    fill.setAttribute("height", (22 * socFrac).toFixed(1));
    fill.setAttribute("fill", socColor);
    const pct = $("bat_pct");
    pct.textContent = soc === null ? "–" : `${Math.round(soc)}%`;
    pct.setAttribute("fill", socColor);
    $("bat_lbl").textContent = !c.battery_power ? "Bateria" : charge > MIN_KW ? "A carregar" : discharge > MIN_KW ? "A descarregar" : "Em repouso";
    $("bat_val").textContent = c.battery_power ? `${this._fmt(Math.abs(bat))} kW` : "";

    // rede
    const gridColor = gridIn > MIN_KW ? COLORS.gridIn : gridOut > MIN_KW ? COLORS.gridOut : COLORS.idle;
    $("grid_circle").setAttribute("stroke", gridColor);
    $("grid_icon").setAttribute("stroke", gridColor === COLORS.idle ? "#8a8a8a" : gridColor);
    $("grid_lbl").textContent = gridIn > MIN_KW ? "Rede · a importar" : gridOut > MIN_KW ? "Rede · a exportar" : "Rede · sem troca";
    $("grid_val").textContent = `${this._fmt(Math.abs(grid))} kW`;

    // rodapé
    if (c.energy_today && $("energy")) {
      const s = this._state(c.energy_today);
      const v = this._num(c.energy_today);
      $("energy").textContent = v === null ? "–" : `${this._fmt(v)} ${s.attributes.unit_of_measurement || "kWh"}`;
    }
    if (c.cost_today && $("cost")) {
      const s = this._state(c.cost_today);
      const v = this._num(c.cost_today);
      $("cost").textContent = v === null ? "–" : `${this._fmt(v)} ${s.attributes.unit_of_measurement || "€"}`;
    }
  }
}

customElements.define("energy-sankey-card", EnergySankeyCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "energy-sankey-card",
  name: "Energy Sankey Card",
  description: "Fluxo de energia solar, bateria, casa e rede em estilo sankey",
});

console.info(`%c ENERGY-SANKEY-CARD %c v${VERSION} `, "background:#FACC15;color:#111;font-weight:600", "background:#1c1c1c;color:#f2f2f2");
