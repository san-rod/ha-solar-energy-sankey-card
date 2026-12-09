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

const VERSION = "2.6.0";

const COLORS = {
  solar: "#FACC15",
  battery: "#4ADE80",
  house: "#60A5FA",
  gridIn: "#A78BFA",
  gridOut: "#F87171",
  idle: "#555555",
  track: "#2a2a2a",
  text: "#f2f2f2",
  muted: "#8f8f8f",
};

const RING = 2 * Math.PI * 34; // anel da bateria
const SOLAR_RING = 2 * Math.PI * 30; // anel do solar
const MIN_KW = 0.01;

// eletrodomésticos por defeito (potência típica em kW)
const DEFAULT_APPLIANCES = [
  { type: "car", power: 2.3 },
  { type: "washer", power: 0.5 },
  { type: "dishwasher", power: 1.2 },
  { type: "water_heater", power: 1.5 },
  { type: "ac", power: 1.0 },
];
const APP_X = 372;
// área útil do desenho (sem margens vazias)
const VB = { x: 28, y: 28, w: 366, h: 336 };

function applianceIcon(type, x, y) {
  switch (type) {
    case "car":
      return `<path d="M${x - 9} ${y + 3} L${x - 9} ${y - 1} L${x - 6} ${y - 6} L${x + 6} ${y - 6} L${x + 9} ${y - 1} L${x + 9} ${y + 3} Z M${x - 9} ${y - 1} L${x + 9} ${y - 1}"/><circle cx="${x - 5}" cy="${y + 4}" r="2"/><circle cx="${x + 5}" cy="${y + 4}" r="2"/>`;
    case "washer":
      return `<rect x="${x - 8}" y="${y - 9}" width="16" height="18" rx="2"/><path d="M${x - 8} ${y - 5} L${x + 8} ${y - 5}"/><circle cx="${x}" cy="${y + 2}" r="4.5"/>`;
    case "dishwasher":
      return `<rect x="${x - 8}" y="${y - 9}" width="16" height="18" rx="2"/><path d="M${x - 8} ${y - 5} L${x + 8} ${y - 5} M${x - 4} ${y} L${x + 4} ${y} M${x - 4} ${y + 4} L${x + 4} ${y + 4}"/>`;
    case "water_heater":
      return `<rect x="${x - 6}" y="${y - 9}" width="12" height="18" rx="5"/><path d="M${x} ${y - 4} L${x} ${y + 2}"/><circle cx="${x}" cy="${y + 4}" r="1.8"/>`;
    case "ac":
      return `<rect x="${x - 10}" y="${y - 7}" width="20" height="9" rx="2"/><path d="M${x - 6} ${y - 1} L${x + 6} ${y - 1} M${x - 6} ${y + 5} L${x - 7} ${y + 8} M${x} ${y + 5} L${x} ${y + 8} M${x + 6} ${y + 5} L${x + 7} ${y + 8}"/>`;
    default: // tomada genérica
      return `<path d="M${x - 4} ${y - 8} L${x - 4} ${y - 3} M${x + 4} ${y - 8} L${x + 4} ${y - 3} M${x - 7} ${y - 3} L${x + 7} ${y - 3} L${x + 7} ${y + 1} A7 7 0 0 1 ${x - 7} ${y + 1} Z M${x} ${y + 8} L${x} ${y + 10}"/>`;
  }
}

class EnergySankeyCard extends HTMLElement {
  setConfig(config) {
    if (!config.grid_power) throw new Error("Falta 'grid_power' na configuração");
    this._config = {
      title: "",
      border: false,
      solar_max: 5,
      scale: 14,
      max_band: 44,
      grid_invert: false,
      battery_invert: false,
      solar_invert: false,
      soc_low: 20,
      soc_mid: 50,
      surplus_include_battery: true,
      ...config,
    };
    const apps = this._config.appliances ?? DEFAULT_APPLIANCES;
    this._apps = apps.slice(0, 6).map((a, i, arr) => ({
      type: a.type || "plug",
      icon: a.icon || "",
      entity: a.entity || "",
      power: Number(a.power ?? 1),
      on_threshold: Number(a.on_threshold ?? 0.03),
      y: 196 + (i - (arr.length - 1) / 2) * (arr.length > 5 ? 44 : 48),
    }));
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
    const v = parseFloat(String(s.state).replace(",", "."));
    return isNaN(v) ? null : v;
  }

  _fmt(v, dec = 2) {
    if (v === null || v === undefined) return "–";
    return v.toFixed(dec).replace(".", ",");
  }

  // tempo até esgotar a bateria (helper em h, min ou s; ou texto já formatado)
  _batteryTime(discharging) {
    const c = this._config;
    if (!c.battery_time) return "";
    // por defeito mostra sempre que o helper tem valor; battery_time_only_discharging: true limita à descarga
    if (c.battery_time_only_discharging && !discharging) return "";
    const s = this._state(c.battery_time);
    if (!s) return "sensor?"; // entity id errado ou inexistente
    if (["unknown", "unavailable", "none", ""].includes(String(s.state).toLowerCase())) return "–";
    // helper do tipo data/hora (ex.: hora a que a bateria chega aos 15%)
    if (s.attributes.device_class === "timestamp" || /^\d{4}-\d{2}-\d{2}T/.test(s.state)) {
      const t = Date.parse(s.state);
      if (!isNaN(t)) return this._fmtMin((t - Date.now()) / 60000);
    }
    // por defeito só o tempo (mesmo tamanho da percentagem); battery_time_suffix: true junta "até X%"
    const suffix = c.battery_time_suffix && c.battery_reserve !== undefined ? ` até ${c.battery_reserve}%` : "";
    const v = parseFloat(String(s.state).replace(",", "."));
    if (isNaN(v) || /[^0-9.,\s-]/.test(String(s.state))) return `${s.state}${suffix}`;
    const unit = (s.attributes.unit_of_measurement || "h").toLowerCase();
    const min = unit.startsWith("min") ? v : unit === "s" ? v / 60 : unit === "d" ? v * 1440 : v * 60;
    const txt = this._fmtMin(min);
    return txt ? `${txt}${suffix}` : "";
  }

  _fmtMin(min) {
    if (!(min > 0)) return "";
    min = Math.round(min);
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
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

    const stat = (key, entity, label, color, extra = "") =>
      entity
        ? `<div class="stat" data-entity="${entity}"><span class="lbl"><span class="sdot" style="background:${color}"></span>${label}</span>` +
          `<span class="val" id="${key}">–</span>${extra}</div>`
        : "";
    const stats = [
      stat("energy", c.energy_today || c.cost_today, c.energy_label || "Consumo", COLORS.house, c.cost_today ? `<span class="cost" id="cost"></span>` : ""),
      stat("solar_today", c.solar_today, c.solar_label || "Solar", COLORS.solar),
      stat("import_today", c.import_today, c.import_label || "Importado", COLORS.gridIn),
      stat("export_today", c.export_today, c.export_label || "Exportado", COLORS.gridOut),
    ].filter(Boolean);
    const footer = stats.length
      ? `<div class="foot" style="grid-template-columns: repeat(${stats.length}, minmax(0, 1fr))">${stats.join("")}</div>`
      : "";
    const appGrads = this._apps
      .map((a, i) => grad(`g_a${i}`, COLORS.house, "#BFDBFE", 254, 0, 355, 0))
      .join("");
    const appBands = this._apps.map((a, i) => band(`b_a${i}`, `g_a${i}`)).join("");
    const appMdi = this._apps
      .map((a, i) =>
        a.icon
          ? `<ha-icon id="a${i}_h" class="appicon" icon="${a.icon}" style="left:${(((APP_X - VB.x) / VB.w) * 100).toFixed(2)}%;top:${(((a.y - VB.y) / VB.h) * 100).toFixed(2)}%"></ha-icon>`
          : ""
      )
      .join("");
    const appNodes = this._apps
      .map(
        (a, i) => `<g class="node" data-entity="${a.entity}">
      <circle id="a${i}_c" cx="${APP_X}" cy="${a.y}" r="17" fill="#161616" stroke-opacity=".7" stroke-width="1.5"/>
      <g id="a${i}_i" fill="none" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">${a.icon ? "" : applianceIcon(a.type, APP_X, a.y)}</g>
    </g>`
      )
      .join("");

    this.shadowRoot.innerHTML = `
<style>
  ha-card { ${c.border ? "" : "border: none; box-shadow: none; --ha-card-border-width: 0;"} padding: ${c.padding ?? "10px 12px"}; box-sizing: border-box; font-family: Roboto, var(--paper-font-body1_-_font-family), sans-serif; }
  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
  .title { margin: 0; font-size: 18px; font-weight: 500; color: var(--primary-text-color, #e8e8e8); }
  svg { display: block; width: 100%; height: auto; overflow: visible; }
  .flowbox { position: relative; }
  .appicon { position: absolute; transform: translate(-50%, -50%); --mdc-icon-size: 20px; width: 20px; height: 20px; display: flex; pointer-events: none; }
  .node { cursor: pointer; }
  .shine { animation: shine 1.4s linear infinite; }
  @keyframes shine { from { stroke-dashoffset: 26; } to { stroke-dashoffset: 0; } }
  .foot { display: grid; gap: 10px; border-top: 1px solid ${COLORS.track}; padding-top: 14px; margin-top: 4px; }
  .stat { display: flex; flex-direction: column; gap: 3px; cursor: pointer; min-width: 0; }
  .lbl { font-size: 12px; color: ${COLORS.muted}; display: flex; align-items: center; gap: 6px; white-space: nowrap; }
  .sdot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: none; }
  .val { font-size: 15px; color: ${COLORS.text}; white-space: nowrap; }
  .cost { font-size: 12px; color: ${COLORS.muted}; }
</style>
<ha-card>
  ${c.title ? `<div class="head"><h2 class="title">${c.title}</h2></div>` : ""}
  <div class="flowbox">
  <svg viewBox="${VB.x} ${VB.y} ${VB.w} ${VB.h}" role="img" aria-label="Fluxo de energia">
    <defs>
      <radialGradient id="glow"><stop offset="0" stop-color="${COLORS.house}" stop-opacity=".28"/><stop offset="1" stop-color="${COLORS.house}" stop-opacity="0"/></radialGradient>
      ${grad("g_sh", COLORS.solar, COLORS.house, 0, 92, 0, 154)}
      ${grad("g_sb", COLORS.solar, COLORS.battery, 0, 92, 0, 162)}
      ${grad("g_bh", COLORS.battery, COLORS.house, 104, 0, 168, 0)}
      ${grad("g_hb", COLORS.house, COLORS.battery, 168, 0, 104, 0)}
      ${grad("g_gh", COLORS.gridIn, COLORS.house, 0, 300, 0, 238)}
      ${grad("g_hg", COLORS.house, COLORS.gridOut, 0, 238, 0, 300)}
      ${appGrads}
    </defs>
    ${appBands}
    ${band("b_sh", "g_sh")}${band("b_sb", "g_sb")}${band("b_bh", "g_bh")}${band("b_hb", "g_hb")}${band("b_gh", "g_gh")}${band("b_hg", "g_hg")}

    <g class="node" data-entity="${c.solar_power || ""}">
      <circle cx="210" cy="62" r="30" fill="#161616" stroke="${COLORS.track}" stroke-width="4"/>
      <circle id="solar_ring" cx="210" cy="62" r="30" fill="none" stroke="${COLORS.solar}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 ${SOLAR_RING}" transform="rotate(-90 210 62)"/>
      <g id="solar_icon" fill="none" stroke="${COLORS.solar}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M197 70 L201 58 L223 58 L219 70 Z M199 64 L221 64 M208 58 L206 70 M215 58 L213 70"/><path d="M204 51 A6 6 0 0 1 216 51 M210 41 L210 43 M201 45 L202.5 46.5 M219 45 L217.5 46.5"/></g>
      <text x="252" y="50" fill="${COLORS.muted}" font-size="13">Solar</text>
      <text id="solar_val" x="252" y="72" fill="${COLORS.text}" font-size="20" font-weight="500">–</text>
      <text id="solar_pct" x="252" y="90" fill="${COLORS.muted}" font-size="12"></text>
    </g>

    <g class="node" data-entity="${c.load_power || ""}">
      <circle cx="210" cy="196" r="66" fill="url(#glow)"/>
      <circle cx="210" cy="196" r="46" fill="#141414" stroke="${COLORS.house}" stroke-width="2"/>
      <g fill="none" stroke="${COLORS.house}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M197 184 L210 172 L223 184 M200 181 L200 195 L220 195 L220 181"/><path d="M211.5 176 L206.5 186 L212.5 186 L209 192" stroke-width="1.5"/></g>
      <text id="load_val" x="210" y="217" fill="${COLORS.text}" font-size="17" font-weight="500" text-anchor="middle">–</text>
      <text x="210" y="231" fill="${COLORS.muted}" font-size="10" text-anchor="middle">Casa</text>
    </g>
    ${appNodes}

    <g class="node" data-entity="${c.battery_soc || c.battery_power || ""}">
      <circle cx="70" cy="196" r="34" fill="#161616" stroke="${COLORS.track}" stroke-width="4"/>
      <circle id="bat_ring" cx="70" cy="196" r="34" fill="none" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 ${RING}" transform="rotate(-90 70 196)"/>
      <rect x="61" y="182" width="18" height="28" rx="3" fill="none" stroke="#cfcfcf" stroke-width="1.6"/><rect x="66" y="178" width="8" height="4" rx="1" fill="#cfcfcf"/>
      <rect id="bat_fill" x="64" y="207" width="12" height="0" rx="1"/>
      <text id="bat_pct" x="70" y="256" font-size="20" font-weight="500" text-anchor="middle">–</text>
      <text id="bat_lbl" x="70" y="276" fill="${COLORS.muted}" font-size="13" text-anchor="middle"></text>
      <text id="bat_val" x="70" y="294" fill="${COLORS.text}" font-size="14" font-weight="500" text-anchor="middle"></text>
      <text id="bat_time" x="70" y="280" fill="${COLORS.text}" font-size="20" font-weight="500" text-anchor="middle"></text>
    </g>

    <g class="node" data-entity="${c.grid_power}">
      <circle id="grid_circle" cx="210" cy="330" r="30" fill="#161616" stroke-opacity=".6" stroke-width="1.5"/>
      <g id="grid_icon" fill="none" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M202 345 L208 315 L212 315 L218 345 M204 335 L216 335 M205.5 326 L214.5 326 M199 320 L221 320 M206 345 L214 335 M214 345 L206 335"/></g>
      <text id="grid_lbl" x="252" y="324" fill="${COLORS.muted}" font-size="13">Rede</text>
      <text id="grid_val" x="252" y="346" fill="${COLORS.text}" font-size="20" font-weight="500">–</text>
    </g>
  </svg>
  ${appMdi}
  </div>
  ${footer}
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

    // ignora pequenas flutuações (por defeito até 0,02 kW)
    const ig = Number(c.ignore_below ?? 0.02);
    const zap = (v) => (Math.abs(v) <= ig ? 0 : v);
    // valores reais (mostrados) e valores filtrados (cores, faixas e estados)
    const pvRaw = Math.max(0, this._kw(c.solar_power, c.solar_invert) ?? 0);
    // sentido dos sensores: grid_positive "import" (positivo = comprar à rede) ou "export" (positivo = vender à rede)
    const gridInvert = c.grid_positive ? String(c.grid_positive).toLowerCase() === "export" : !!c.grid_invert;
    const batInvert = c.battery_positive ? String(c.battery_positive).toLowerCase() === "charge" : !!c.battery_invert;
    const gridRaw = this._kw(c.grid_power, gridInvert) ?? 0; // + importa, - exporta
    const pv = zap(pvRaw);
    const grid = zap(gridRaw);
    const loadSensor = this._kw(c.load_power, false);
    // bateria: do sensor, ou calculada pelo balanço (casa - solar - rede) quando só há sensor da casa
    const derived = !c.battery_power && loadSensor !== null;
    let bat = derived
      ? loadSensor - pv - grid
      : this._kw(c.battery_power, batInvert) ?? 0; // + descarga, - carga
    const batRaw = bat;
    if (Math.abs(bat) <= Number(c.battery_deadband ?? ig)) bat = 0;
    const hasBat = !!c.battery_power || derived;
    const soc = this._num(c.battery_soc);

    const discharge = Math.max(0, bat);
    const charge = Math.max(0, -bat);
    const gridIn = Math.max(0, grid);
    const gridOut = Math.max(0, -grid);

    let load = loadSensor;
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
    $("solar_val").textContent = c.solar_power ? `${this._fmt(pvRaw)} kW` : "–";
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
    $("bat_lbl").textContent = !hasBat ? "Bateria" : charge > MIN_KW ? "A carregar" : discharge > MIN_KW ? "A descarregar" : "Em repouso";
    const bt = this._batteryTime(discharge > MIN_KW);
    $("bat_time").textContent = bt;
    // com o tempo visível, o estado e a potência descem uma linha
    $("bat_lbl").setAttribute("y", bt ? "300" : "276");
    $("bat_val").setAttribute("y", bt ? "318" : "294");
    $("bat_val").textContent = hasBat ? `${this._fmt(Math.abs(batRaw))} kW` : "";

    // rede
    const gridColor = gridIn > MIN_KW ? COLORS.gridIn : gridOut > MIN_KW ? COLORS.gridOut : COLORS.idle;
    $("grid_circle").setAttribute("stroke", gridColor);
    $("grid_icon").setAttribute("stroke", gridColor === COLORS.idle ? "#8a8a8a" : gridColor);
    $("grid_lbl").textContent = gridIn > MIN_KW ? "Rede · a importar" : gridOut > MIN_KW ? "Rede · a exportar" : "Rede · sem troca";
    $("grid_val").textContent = `${this._fmt(Math.abs(gridRaw))} kW`;

    // eletrodomésticos
    // excedente solar: só conta energia que vem do solar (à noite é sempre 0)
    const surplus = Math.min(pv, gridOut + (c.surplus_include_battery ? solarToBat : 0));
    this._apps.forEach((a, i) => {
      let kw = 0;
      const st = this._state(a.entity);
      if (st) {
        if (["on", "off"].includes(st.state)) kw = st.state === "on" ? a.power : 0;
        else kw = Math.max(0, this._kw(a.entity, false) ?? 0);
      }
      const on = kw > Math.max(a.on_threshold, ig);
      this._setBand(`b_a${i}`, `M254 196 C300 196 318 ${a.y} 355 ${a.y}`, on ? kw : 0);
      const color = on ? COLORS.house : surplus >= a.power ? COLORS.solar : "#3a3a3a";
      const iconColor = on ? "#e8e8e8" : surplus >= a.power ? COLORS.solar : "#6b6b6b";
      $(`a${i}_c`).setAttribute("stroke", color);
      $(`a${i}_i`).setAttribute("stroke", iconColor);
      const h = $(`a${i}_h`);
      if (h) h.style.color = iconColor;
    });

    // rodapé
    const daily = (key, id) => {
      if (!id || !$(key)) return;
      const s = this._state(id);
      const v = this._num(id);
      $(key).textContent = v === null ? "–" : `${this._fmt(v, c.energy_decimals ?? 1)} ${s.attributes.unit_of_measurement || "kWh"}`;
    };
    daily("solar_today", c.solar_today);
    daily("import_today", c.import_today);
    daily("export_today", c.export_today);
    if (c.energy_today && $("energy")) {
      const s = this._state(c.energy_today);
      const v = this._num(c.energy_today);
      $("energy").textContent = v === null ? "–" : `${this._fmt(v, c.energy_decimals ?? 1)} ${s.attributes.unit_of_measurement || "kWh"}`;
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
