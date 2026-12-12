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

const VERSION = "2.10.1";

const COLORS = {
  solar: "#FACC15",
  battery: "#4ADE80",
  house: "#60A5FA",
  gridIn: "#F87171", // importar da rede: vermelho
  gridOut: "#A78BFA", // exportar para a rede: roxo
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
// raio das bolas (as faixas entram até ao centro e nunca são mais largas do que band_ratio × diâmetro)
const R = { solar: 30, house: 46, battery: 34, grid: 30, app: 17 };

// tempo (estado da entidade weather) -> ícone e cor
const WEATHER = {
  sunny: ["mdi:weather-sunny", COLORS.solar],
  "clear-night": ["mdi:weather-night", "#CBD5E1"],
  partlycloudy: ["mdi:weather-partly-cloudy", "#FDE68A"],
  cloudy: ["mdi:weather-cloudy", "#9CA3AF"],
  fog: ["mdi:weather-fog", "#9CA3AF"],
  windy: ["mdi:weather-windy", "#9CA3AF"],
  "windy-variant": ["mdi:weather-windy-variant", "#9CA3AF"],
  rainy: ["mdi:weather-rainy", "#93C5FD"],
  pouring: ["mdi:weather-pouring", "#93C5FD"],
  hail: ["mdi:weather-hail", "#93C5FD"],
  snowy: ["mdi:weather-snowy", "#E5E7EB"],
  "snowy-rainy": ["mdi:weather-snowy-rainy", "#E5E7EB"],
  lightning: ["mdi:weather-lightning", "#FBBF24"],
  "lightning-rainy": ["mdi:weather-lightning-rainy", "#93C5FD"],
  exceptional: ["mdi:alert-circle-outline", "#F87171"],
};
// arco do sol (canto superior esquerdo): centro, raios e linha do horizonte
const SUN = { cx: 80, cy: 78, rx: 42, ry: 32 };

// elevação do sol (graus) num instante, pela latitude/longitude do HA (fórmula simplificada, erro < 1°)
function sunElevation(ms, lat, lon) {
  const rad = Math.PI / 180;
  const d = ms / 864e5 - 10957.5; // dias desde J2000.0
  const g = (357.529 + 0.98560028 * d) * rad;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 3.6e-7 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const H = (280.46061837 + 360.98564736629 * d + lon) * rad - ra;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(H)) / rad;
}
// ícone do tempo ao lado do texto "Solar"
const WX = { x: 297, y: 45 };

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
      band_ratio: 0.75,
      weather_entity: "weather.forecast_home",
      sun_entity: "sun.sun",
      useful_elevation: 10,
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

  // energia em kWh (converte Wh / MWh pela unidade do sensor)
  _kwh(id) {
    const v = this._num(id);
    if (v === null) return null;
    const unit = (this._state(id).attributes.unit_of_measurement || "kWh").toLowerCase();
    return unit === "wh" ? v / 1000 : unit === "mwh" ? v * 1000 : v;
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

  // tempo calculado pelo cartão (sem helpers): a carregar = até battery_max_soc; a descarregar = até battery_reserve.
  // usa a potência média dos últimos battery_avg_minutes (histórico do HA) para não saltar a cada leitura
  _calcBatteryTime(soc, batNow) {
    const c = this._config;
    const cap = Number(c.battery_capacity);
    if (!(cap > 0) || soc === null) return "";
    const avg = this._batAvg();
    if (batNow < -MIN_KW) {
      const maxSoc = Number(c.battery_max_soc ?? 100);
      if (soc >= maxSoc) return "";
      const p = avg !== null && avg < -0.05 ? -avg : -batNow;
      return this._fmtHM((((maxSoc - soc) / 100) * cap * 60) / (p * Number(c.battery_charge_efficiency ?? 0.95)));
    }
    if (batNow > MIN_KW) {
      const res = Number(c.battery_reserve ?? 0);
      if (soc <= res) return "";
      const p = avg !== null && avg > 0.05 ? avg : batNow;
      return this._fmtHM((((soc - res) / 100) * cap * Number(c.battery_discharge_efficiency ?? 0.9) * 60) / p);
    }
    return "";
  }

  // potência média da bateria (kW, + descarga / - carga), atualizada a cada 5 min a partir do histórico
  _batAvg() {
    const mins = Number(this._config.battery_avg_minutes ?? 30);
    if (!(mins > 0) || !this._hass?.callWS) return null;
    if ((!this._ba || Date.now() - this._ba.t > 5 * 60000) && !this._baBusy) this._fetchBatAvg(mins);
    return this._ba ? this._ba.v : null;
  }

  async _fetchBatAvg(mins) {
    this._baBusy = true;
    const c = this._config;
    const two = !!(c.battery_charge_power || c.battery_discharge_power);
    const ids = (two ? [c.battery_charge_power, c.battery_discharge_power] : [c.battery_power]).filter(
      (id) => id && this._state(id)
    );
    let v = null;
    try {
      if (ids.length) {
        const end = Date.now();
        const start = end - mins * 60000;
        const res = await this._hass.callWS({
          type: "history/history_during_period",
          start_time: new Date(start).toISOString(),
          end_time: new Date(end).toISOString(),
          entity_ids: ids,
          minimal_response: true,
          no_attributes: true,
          significant_changes_only: false,
        });
        // média ponderada pelo tempo (cada valor vale até à leitura seguinte), em kW
        const avg = (id) => {
          const arr = (res && res[id]) || [];
          const unit = (this._state(id)?.attributes.unit_of_measurement || "").toLowerCase();
          const k = unit === "w" ? 0.001 : unit === "mw" ? 1000 : 1;
          let sum = 0;
          let tot = 0;
          for (let i = 0; i < arr.length; i++) {
            const t0 = Math.max(start, (arr[i].lu ?? arr[i].lc ?? start / 1000) * 1000);
            const t1 = i + 1 < arr.length ? (arr[i + 1].lu ?? arr[i + 1].lc) * 1000 : end;
            const x = parseFloat(arr[i].s);
            if (isNaN(x) || !(t1 > t0)) continue;
            sum += x * (t1 - t0);
            tot += t1 - t0;
          }
          return tot > 0 ? (sum / tot) * k : null;
        };
        if (two) {
          const d = c.battery_discharge_power ? avg(c.battery_discharge_power) : 0;
          const ch = c.battery_charge_power ? avg(c.battery_charge_power) : 0;
          if (d !== null || ch !== null) v = Math.max(0, d ?? 0) - Math.max(0, ch ?? 0);
        } else {
          const a = avg(c.battery_power);
          const inv = c.battery_positive ? String(c.battery_positive).toLowerCase() === "charge" : !!c.battery_invert;
          if (a !== null) v = inv ? -a : a;
        }
      }
    } catch (e) {
      v = null;
    }
    this._ba = { t: Date.now(), v };
    this._baBusy = false;
    this._update();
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
      if (!isNaN(t)) return this._fmtHM((t - Date.now()) / 60000);
    }
    // por defeito só o tempo (mesmo tamanho da percentagem); battery_time_suffix: true junta "até X%"
    const suffix = c.battery_time_suffix && c.battery_reserve !== undefined ? ` até ${c.battery_reserve}%` : "";
    const v = parseFloat(String(s.state).replace(",", "."));
    if (isNaN(v) || /[^0-9.,\s-]/.test(String(s.state))) return `${s.state}${suffix}`;
    const unit = (s.attributes.unit_of_measurement || "h").toLowerCase();
    const min = unit.startsWith("min") ? v : unit === "s" ? v / 60 : unit === "d" ? v * 1440 : v * 60;
    const txt = this._fmtHM(min);
    return txt ? `${txt}${suffix}` : "";
  }

  // formato curto para o arco do sol: "7h07", "0h38"
  _fmtHM(min) {
    if (!(min > 0)) return "";
    min = Math.round(min);
    return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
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
    // preço da energia (€/kWh): com ele o cartão calcula o custo e a poupança de hoje, sem helpers
    const price = Number(c.price) > 0;
    const showCost = !!c.cost_today || (price && !!c.import_today);
    const showSavings = price && !!c.energy_today && !!c.import_today;
    // importado e exportado numa só coluna: um título e os dois números por baixo (vermelho = importado, roxo = exportado)
    const gridVal = (key, entity, color) =>
      entity ? `<span class="val" data-entity="${entity}"><span class="mdot" style="background:${color}"></span><span id="${key}">–</span></span>` : "";
    const gridPair =
      c.import_today || c.export_today
        ? `<div class="stat"><span class="lbl"><span class="sdot" style="background:linear-gradient(90deg, ${COLORS.gridIn} 50%, ${COLORS.gridOut} 50%)"></span>${c.grid_label || "Imp/Exp"}</span>` +
          gridVal("import_today", c.import_today, COLORS.gridIn) +
          gridVal("export_today", c.export_today, COLORS.gridOut) +
          `</div>`
        : "";
    const stats = [
      stat("energy", c.energy_today || c.cost_today, c.energy_label || "Consumo", COLORS.house, showCost ? `<span class="cost" id="cost"></span>` : ""),
      stat("solar_today", c.solar_today, c.solar_label || "Solar", COLORS.solar),
      gridPair,
      showSavings
        ? stat("savings", c.energy_today, c.savings_label || "Poupado", COLORS.battery, `<span class="cost" id="savings_kwh"></span>`)
        : "",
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
    const pos = (x, y) => `left:${(((x - VB.x) / VB.w) * 100).toFixed(2)}%;top:${(((y - VB.y) / VB.h) * 100).toFixed(2)}%`;
    const wxIcon = c.weather_entity
      ? `<ha-icon id="wx" class="wxicon" data-entity="${c.weather_entity}" style="${pos(WX.x, WX.y)}"></ha-icon>`
      : "";
    const S = SUN;
    const sunSvg = c.sun_entity
      ? `<g id="sun_g" class="node" data-entity="${c.sun_entity}" style="display:none">
      <rect x="${S.cx - S.rx - 12}" y="${S.cy - S.ry - 12}" width="${2 * S.rx + 24}" height="${S.ry + 28}" fill="transparent"/>
      <line x1="${S.cx - S.rx - 10}" y1="${S.cy}" x2="${S.cx + S.rx + 10}" y2="${S.cy}" stroke="#333" stroke-width="1"/>
      <path d="M${S.cx - S.rx} ${S.cy} A${S.rx} ${S.ry} 0 0 1 ${S.cx + S.rx} ${S.cy}" fill="none" stroke="#3d3d3d" stroke-width="1.5" stroke-dasharray="2 4" stroke-linecap="round"/>
      <path id="sun_past" fill="none" stroke-opacity=".35" stroke-width="1.5" stroke-linecap="round"/>
      <path id="sun_useful" fill="none" stroke-width="2.5" stroke-linecap="round"/>
      <circle id="sun_halo" r="12"/>
      <text id="sun_main" x="${S.cx}" y="${S.cy - 12}" fill="${COLORS.text}" font-size="12.5" font-weight="500" text-anchor="middle"></text>
      <text id="sun_sub" x="${S.cx}" y="${S.cy - 3}" fill="${COLORS.muted}" font-size="9" text-anchor="middle"></text>
      <text id="sun_rise" x="${S.cx - S.rx - 6}" y="${S.cy + 13}" fill="${COLORS.muted}" font-size="10" text-anchor="start"></text>
      <text id="sun_set" x="${S.cx + S.rx + 6}" y="${S.cy + 13}" fill="${COLORS.muted}" font-size="10" text-anchor="end"></text>
    </g>`
      : "";
    const sunIcon = c.sun_entity ? `<ha-icon id="sun_icon" class="skyicon"></ha-icon>` : "";

    this.shadowRoot.innerHTML = `
<style>
  ha-card { ${c.border ? "" : "border: none; box-shadow: none; --ha-card-border-width: 0;"} padding: ${c.padding ?? "10px 12px"}; box-sizing: border-box; font-family: Roboto, var(--paper-font-body1_-_font-family), sans-serif; }
  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
  .title { margin: 0; font-size: 18px; font-weight: 500; color: var(--primary-text-color, #e8e8e8); }
  svg { display: block; width: 100%; height: auto; overflow: visible; }
  .flowbox { position: relative; }
  .appicon { position: absolute; transform: translate(-50%, -50%); --mdc-icon-size: 20px; width: 20px; height: 20px; display: flex; pointer-events: none; }
  .wxicon { position: absolute; transform: translate(-50%, -50%); --mdc-icon-size: 20px; width: 20px; height: 20px; display: none; cursor: pointer; }
  .skyicon { position: absolute; transform: translate(-50%, -50%); --mdc-icon-size: 18px; width: 18px; height: 18px; display: none; pointer-events: none; }
  .node { cursor: pointer; }
  .shine { animation: shine 1.4s linear infinite; }
  @keyframes shine { from { stroke-dashoffset: 26; } to { stroke-dashoffset: 0; } }
  .foot { display: grid; gap: 10px; border-top: 1px solid ${COLORS.track}; padding-top: 14px; margin-top: 4px; }
  .stat { display: flex; flex-direction: column; gap: 3px; cursor: pointer; min-width: 0; }
  .lbl { font-size: 12px; color: ${COLORS.muted}; display: flex; align-items: center; gap: 6px; white-space: nowrap; }
  .sdot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: none; }
  .val { font-size: 15px; color: ${COLORS.text}; white-space: nowrap; }
  .cost { font-size: 12px; color: ${COLORS.muted}; }
  .foot { align-items: start; }
  .mdot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; margin-right: 5px; vertical-align: middle; }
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
    ${sunSvg}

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
  ${wxIcon}
  ${sunIcon}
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

  // as faixas começam e acabam no centro das bolas (ficam por baixo delas), sem espaço junto à borda
  _setBand(id, d, kw, w = this._width(kw)) {
    const a = this.shadowRoot.getElementById(id);
    const b = this.shadowRoot.getElementById(id + "s");
    if (!(kw > MIN_KW) || !(w > 0)) {
      a.style.display = "none";
      b.style.display = "none";
      return;
    }
    for (const el of [a, b]) {
      if (el.getAttribute("d") !== d) el.setAttribute("d", d);
      el.setAttribute("stroke-width", w.toFixed(1));
      el.style.display = "";
    }
  }

  // largura em px; limit = largura máxima para caber na bola mais pequena da ligação
  _width(kw, limit = Infinity) {
    if (!(kw > MIN_KW)) return 0;
    return Math.max(3, Math.min(kw * this._config.scale, this._config.max_band, limit));
  }

  // largura máxima de uma faixa que entra numa bola de raio r
  _fit(r) {
    const ratio = Math.max(0.2, Math.min(Number(this._config.band_ratio) || 0.75, 1));
    return 2 * r * ratio;
  }

  _hhmm(ms) {
    const opts = { hour: "2-digit", minute: "2-digit", hour12: false };
    try {
      return new Date(ms).toLocaleTimeString("pt-PT", { ...opts, timeZone: this._hass.config?.time_zone });
    } catch (e) {
      return new Date(ms).toLocaleTimeString("pt-PT", opts);
    }
  }

  // janela de "luz útil" do dia: entre a hora a que o sol sobe acima de useful_elevation e a hora a que desce abaixo
  _usefulWindow(rise, set) {
    const c = this._config;
    const thr = Number(c.useful_elevation ?? 10);
    const key = `${rise}|${set}|${thr}`;
    if (this._uw && this._uw.key === key) return this._uw.val;
    const lat = Number(this._hass.config?.latitude);
    const lon = Number(this._hass.config?.longitude);
    let val;
    if (isNaN(lat) || isNaN(lon)) {
      // sem coordenadas: aproximação (1 h depois do nascer até 1 h antes do pôr)
      val = set - rise > 2 * 36e5 ? { start: rise + 36e5, end: set - 36e5 } : null;
    } else {
      const step = 5 * 60000;
      let prevT = rise;
      let prevE = sunElevation(rise, lat, lon);
      let start = null;
      let end = null;
      for (let t = rise + step; t <= set + step; t += step) {
        const e = sunElevation(t, lat, lon);
        const at = prevT + ((thr - prevE) / (e - prevE || 1e-9)) * (t - prevT); // interpolação linear
        if (start === null && prevE < thr && e >= thr) start = at;
        if (start !== null && prevE >= thr && e < thr) end = at;
        prevT = t;
        prevE = e;
      }
      val = start !== null && end !== null ? { start, end } : null;
    }
    this._uw = { key, val };
    return val;
  }

  // ícone do tempo (estado atual da entidade weather) ao lado de "Solar" e no arco do sol (sun.sun)
  _updateSky() {
    const c = this._config;
    const $ = (id) => this.shadowRoot.getElementById(id);
    const sun = this._state(c.sun_entity);
    const night = sun ? sun.state === "below_horizon" : false;
    const w = this._state(c.weather_entity);
    const cond = w ? String(w.state) : "";
    let [icon, color] = WEATHER[cond] || ["", ""];
    if (cond === "partlycloudy" && night) [icon, color] = ["mdi:weather-night-partly-cloudy", "#CBD5E1"];
    const setIcon = (el, ic, col) => {
      if (!el) return;
      if (!ic) {
        el.style.display = "none";
        return;
      }
      if (el.getAttribute("icon") !== ic) el.setAttribute("icon", ic);
      el.style.color = col;
      el.style.display = "flex";
    };

    const wx = $("wx");
    if (wx) {
      setIcon(wx, icon, color);
      wx.title = cond;
    }

    const g = $("sun_g");
    if (!g) return;
    const sunIcon = $("sun_icon");
    const nr = sun ? Date.parse(sun.attributes.next_rising) : NaN;
    const ns = sun ? Date.parse(sun.attributes.next_setting) : NaN;
    if (isNaN(nr) || isNaN(ns)) {
      g.style.display = "none";
      setIcon(sunIcon, "");
      return;
    }
    g.style.display = "";
    // de dia: pôr do sol de hoje = next_setting; nascer de hoje ≈ next_rising − 1 dia
    // de noite: próximo nascer e pôr do sol
    const now = Date.now();
    const rise = night ? nr : nr - 864e5;
    const set = ns;
    $("sun_rise").textContent = this._hhmm(rise);
    $("sun_set").textContent = this._hhmm(set);
    const S = SUN;
    const show = (el, on) => (el.style.display = on ? "" : "none");
    const fracOf = (t) => Math.max(0, Math.min((t - rise) / (set - rise), 1));
    const pt = (f) => {
      const th = Math.PI * (1 - f);
      return [(S.cx + S.rx * Math.cos(th)).toFixed(1), (S.cy - S.ry * Math.sin(th)).toFixed(1)];
    };
    const arc = (f0, f1) => {
      const [x0, y0] = pt(f0);
      const [x1, y1] = pt(f1);
      return `M${x0} ${y0} A${S.rx} ${S.ry} 0 0 1 ${x1} ${y1}`;
    };
    const main = $("sun_main");
    const sub = $("sun_sub");

    if (night || !(set > rise)) {
      for (const id of ["sun_halo", "sun_past", "sun_useful"]) show($(id), false);
      setIcon(sunIcon, "");
      main.textContent = this._fmtHM((nr - now) / 60000);
      sub.textContent = main.textContent ? "até nascer" : "";
      return;
    }

    // cor do sol e do arco conforme o tempo (sol, pouco nublado, nublado, chuva…)
    const dayCond = cond === "clear-night" ? "sunny" : cond;
    const [dayIcon, dayColor] = WEATHER[dayCond] || WEATHER.sunny;
    const bright = dayCond === "sunny" || !WEATHER[dayCond] ? 1 : dayCond === "partlycloudy" ? 0.8 : 0.55;

    const f = fracOf(now);
    const [x, y] = pt(f);
    const halo = $("sun_halo");
    halo.setAttribute("cx", x);
    halo.setAttribute("cy", y);
    halo.setAttribute("fill", dayColor);
    halo.setAttribute("fill-opacity", (0.22 * bright).toFixed(2));
    show(halo, true);
    if (sunIcon) {
      sunIcon.style.left = `${(((x - VB.x) / VB.w) * 100).toFixed(2)}%`;
      sunIcon.style.top = `${(((y - VB.y) / VB.h) * 100).toFixed(2)}%`;
      setIcon(sunIcon, dayIcon, dayColor);
    }

    // arco já percorrido (apagado) e luz útil que falta (forte); o resto fica tracejado
    const past = $("sun_past");
    past.setAttribute("stroke", dayColor);
    past.setAttribute("d", arc(0, f));
    show(past, f > 0.01);
    const uw = this._usefulWindow(rise, set);
    const useful = $("sun_useful");
    const u0 = uw ? Math.max(now, uw.start) : null;
    if (uw && uw.end > u0) {
      useful.setAttribute("stroke", dayColor);
      useful.setAttribute("stroke-opacity", (0.95 * bright).toFixed(2));
      useful.setAttribute("d", arc(fracOf(u0), fracOf(uw.end)));
      show(useful, true);
      main.textContent = this._fmtHM((uw.end - u0) / 60000);
      sub.textContent = "luz útil";
    } else {
      show(useful, false);
      main.textContent = this._fmtHM((set - now) / 60000);
      sub.textContent = main.textContent ? "até ao pôr" : "";
    }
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
    // bateria: dois sensores (carga e descarga, ambos positivos), um sensor com sinal,
    // ou calculada pelo balanço (casa - solar - rede) quando só há sensor da casa
    const two = !!(c.battery_charge_power || c.battery_discharge_power);
    const derived = !two && !c.battery_power && loadSensor !== null;
    let bat;
    if (two) {
      const dis = Math.max(0, this._kw(c.battery_discharge_power, false) ?? 0);
      const chg = Math.max(0, this._kw(c.battery_charge_power, false) ?? 0);
      bat = dis - chg;
    } else if (derived) bat = loadSensor - pv - grid;
    else bat = this._kw(c.battery_power, batInvert) ?? 0; // + descarga, - carga
    // sensor configurado mas inexistente: avisa em vez de mostrar "Em repouso"
    const batMissing = [two ? c.battery_charge_power : c.battery_power, two ? c.battery_discharge_power : null].some(
      (id) => id && !this._state(id)
    );
    const batRaw = bat;
    if (Math.abs(bat) <= Number(c.battery_deadband ?? ig)) bat = 0;
    const hasBat = two || !!c.battery_power || derived;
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

    // faixas do solar lado a lado; juntas nunca passam de band_ratio × diâmetro da bola do solar
    const solarFit = this._fit(R.solar);
    let wsb = this._width(solarToBat, solarFit);
    let wsh = this._width(solarToHouse, solarFit);
    if (wsb + wsh > solarFit) {
      const f = solarFit / (wsb + wsh);
      wsb *= f;
      wsh *= f;
    }
    const x0 = 210 - (wsb + wsh) / 2;
    const xb = (x0 + wsb / 2).toFixed(1);
    const xh = (x0 + wsb + wsh / 2).toFixed(1);
    const batFit = this._fit(R.battery);
    const gridFit = this._fit(R.grid);
    this._setBand("b_sb", `M${xb} 62 L${xb} 92 C${xb} 140 70 118 70 162 L70 196`, solarToBat, wsb);
    this._setBand("b_sh", `M${xh} 62 L${xh} 196`, solarToHouse, wsh);
    this._setBand("b_bh", "M70 196 L210 196", discharge, this._width(discharge, batFit));
    this._setBand("b_hb", "M210 196 L70 196", otherToBat, this._width(otherToBat, batFit));
    this._setBand("b_gh", "M210 330 L210 196", gridIn, this._width(gridIn, gridFit));
    this._setBand("b_hg", "M210 196 L210 330", gridOut, this._width(gridOut, gridFit));

    // solar
    const solarOn = pv > MIN_KW;
    const frac = Math.min(pv / c.solar_max, 1);
    const ring = $("solar_ring");
    ring.setAttribute("stroke-dasharray", `${(SOLAR_RING * frac).toFixed(1)} ${SOLAR_RING.toFixed(1)}`);
    ring.setAttribute("stroke-opacity", solarOn ? "1" : "0");
    $("solar_icon").setAttribute("stroke", solarOn ? COLORS.solar : COLORS.idle);
    $("solar_val").textContent = c.solar_power ? `${this._fmt(pvRaw)} kW` : "–";
    $("solar_pct").textContent = c.solar_power ? `${Math.round(frac * 100)}% de ${String(c.solar_max).replace(".", ",")} kWp` : "";

    // tempo e posição do sol
    this._updateSky();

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
    $("bat_lbl").textContent = !hasBat
      ? "Bateria"
      : batMissing
        ? "sensor?"
        : charge > MIN_KW
          ? "A carregar"
          : discharge > MIN_KW
            ? "A descarregar"
            : "Em repouso";
    // tempo: do helper battery_time, ou calculado pelo cartão com battery_capacity
    const bt = c.battery_time ? this._batteryTime(discharge > MIN_KW) : this._calcBatteryTime(soc, bat);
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
      this._setBand(
        `b_a${i}`,
        `M210 196 L254 196 C300 196 318 ${a.y} 355 ${a.y} L${APP_X} ${a.y}`,
        on ? kw : 0,
        this._width(on ? kw : 0, this._fit(R.app))
      );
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
    const cur = c.currency || "€";
    const price = Number(c.price);
    const imp = this._kwh(c.import_today);
    if ($("cost")) {
      if (c.cost_today) {
        const s = this._state(c.cost_today);
        const v = this._num(c.cost_today);
        $("cost").textContent = v === null ? "–" : `${this._fmt(v)} ${s.attributes.unit_of_measurement || cur}`;
      } else {
        // custo = energia importada × preço
        $("cost").textContent = imp === null ? "–" : `${this._fmt(imp * price)} ${cur}`;
      }
    }
    if ($("savings")) {
      // poupança = energia que a casa não comprou à rede (consumo − importado) × preço + exportado × preço de venda
      const cons = this._kwh(c.energy_today);
      const exp = this._kwh(c.export_today) ?? 0;
      if (cons === null || imp === null) {
        $("savings").textContent = "–";
        $("savings_kwh").textContent = "";
      } else {
        const own = Math.max(0, cons - imp);
        const val = own * price + exp * Number(c.export_price ?? 0);
        $("savings").textContent = `${this._fmt(val)} ${cur}`;
        $("savings_kwh").textContent = `de ${this._fmt(own, c.energy_decimals ?? 1)} kWh`;
      }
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
