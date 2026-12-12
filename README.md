# Solar Energy Sankey Card

A custom Home Assistant Lovelace card that shows your home's energy flow in real time, drawn as animated sankey bands.

- **Solar** on top, with a ring showing current production as a share of your panels' peak power (kWp), and a weather icon (sunny, partly cloudy, cloudy, rain, night…) from your weather entity next to the label.
- **Sun arc** in the top-left corner, from sunrise to sunset, with today's sunrise and sunset times:
  - the weather icon rides the arc at the sun's current place in the day, and the arc takes the weather colour (yellow = sunny, pale yellow = partly cloudy, grey = cloudy, blue = rain);
  - the bright part of the arc is the **useful light left for production** (sun above `useful_elevation`, 10° by default), and the centre shows how long that is (e.g. "5h20 luz útil");
  - after that it shows the time until sunset ("até ao pôr"), and at night the time until sunrise ("até nascer").
- **House** in the centre, with the current load inside.
- **Battery** on the left, with a state-of-charge ring coloured red / yellow / green, and the time left until the reserve level while discharging.
- **Grid** at the bottom: red when importing, purple when exporting.
- **Appliances** on the right (EV charger, washing machine, dishwasher, water heater, AC, …):
  - blue with a sankey band while running,
  - yellow when there is enough surplus to switch it on,
  - grey when there is not.
- Band width is proportional to power, and the bands are animated in the direction of the flow. Bands run into the centre of each circle (no gap at the edge) and are never wider than the circle they connect to (`band_ratio`).
- Footer with today's totals: consumption (and cost), solar, imported and exported energy (one "Imp/Exp" column with both numbers: red dot = imported, purple dot = exported), and **money saved today**. With `price` set, the card calculates the cost and the savings itself — no helpers needed.
- Tap any circle or total to open that entity's history.

> The card's labels are in Portuguese (e.g. "Casa", "Rede · a exportar"). The footer labels can be changed with the `*_label` options.

## Installation

### HACS (custom repository)
1. HACS > ⋮ (top right) > **Custom repositories**.
2. Add this repository's URL, category **Dashboard**, and click **Add**.
3. Find **Solar Energy Sankey Card** in HACS and click **Download**.
4. Refresh your browser (Ctrl+F5). In the companion app: Settings > Companion app > Debugging > Reset frontend cache.

### Manual
1. Copy the card's `.js` file to `/config/www/`.
2. Settings > Dashboards > ⋮ > **Resources** > **Add resource**:
   - URL: `/local/<file-name>.js?v=1`
   - Resource type: **JavaScript module**
   (If you don't see "Resources", turn on Advanced mode in your user profile.)
3. Refresh your browser.

### Updating
- HACS: open the card > ⋮ > **Update information** > **Download**, then clear the cache.
- Manual: replace the file and bump the resource version (`?v=2`, `?v=3`, …).

## Configuration

Edit your dashboard > **Add card** > **Manual**, and paste:

```yaml
type: custom:energy-sankey-card
solar_power: sensor.inverter_pv_power
solar_max: 5
load_power: sensor.inverter_load_power
battery_soc: sensor.inverter_battery_soc
battery_time: sensor.battery_time_left
battery_reserve: 15
grid_power: sensor.grid_meter_power
grid_positive: import
energy_today: sensor.load_energy_today
cost_today: sensor.energy_cost_today
solar_today: sensor.solar_energy_today
import_today: sensor.grid_import_today
export_today: sensor.grid_export_today
appliances:
  - type: car
    icon: mdi:car-electric
    power: 2.3
    # entity: sensor.ev_charger_power
  - type: washer
    icon: mdi:washing-machine
    power: 0.5
  - type: dishwasher
    icon: mdi:dishwasher
    power: 1.2
  - type: water_heater
    icon: mdi:water-boiler
    power: 1.5
  - type: ac
    icon: mdi:air-conditioner
    power: 1.0
```

Power sensors can be in W or kW; the card converts them using each sensor's unit.

### Sign conventions (direction of the sensors)
Tell the card what a **positive** value means on your sensors:

| Option | Value | Meaning |
|---|---|---|
| `grid_positive` | `import` | the grid sensor is **positive when you buy** energy from the grid (and negative when you export) |
| | `export` | the grid sensor is **positive when you sell** energy to the grid (and negative when you import) |
| `battery_positive` | `discharge` | the battery sensor is **positive when the battery is discharging** |
| | `charge` | the battery sensor is **positive when the battery is charging** |

How to check: at night, with the house using energy and no solar, look at your grid sensor in Developer tools > States. If it is positive, use `grid_positive: import`. If it is negative, use `grid_positive: export`.

The older options `grid_invert` / `battery_invert` still work (`grid_invert: true` = `grid_positive: export`, `battery_invert: true` = `battery_positive: charge`). If both are set, `grid_positive` / `battery_positive` win.

### Battery power from the energy balance
If you don't have a reliable battery power sensor, leave out `battery_power` and set `load_power`. The card then calculates battery power as **load − solar − grid**.

### Appliances
| Option | Description | Default |
|---|---|---|
| `type` | `car`, `washer`, `dishwasher`, `water_heater`, `ac` (any other value shows a plug icon) | `plug` |
| `icon` | Any Home Assistant icon, e.g. `mdi:car-electric`. Without it, the card's built-in drawing is used | built-in |
| `power` | Typical power in kW while running; used to decide whether the surplus is enough | 1 |
| `entity` | Power sensor (W or kW), or a `switch` / `binary_sensor` (`on` = running at the typical power) | none |
| `on_threshold` | Above this value (kW) the appliance counts as running | 0.03 |

Up to 6 appliances. Without `appliances`, the five default ones above are shown.

**Surplus** is solar surplus only: solar power going to the grid + solar power charging the battery (never more than the current solar production, so at night it is always 0). To count only grid export, set `surplus_include_battery: false`.

### All options
| Option | Description | Default |
|---|---|---|
| `solar_power` | Solar power sensor | – |
| `solar_max` | Peak power of your panels in kWp (solar ring) | 5 |
| `solar_invert` | Invert the solar sensor sign | false |
| `load_power` | House load sensor; if omitted, load is calculated | calculated |
| `battery_power` | Battery power sensor (see sign conventions) | – |
| `battery_charge_power`, `battery_discharge_power` | Alternative to `battery_power`: two sensors, both positive (e.g. Growatt "Battery charging" and "Battery discharging"). No helper needed. If a configured battery sensor doesn't exist, the card shows `sensor?` instead of "Em repouso" | – |
| `battery_capacity` | Battery capacity in kWh. With it (and no `battery_time`), the card calculates the time itself: time to full while charging, time to `battery_reserve` while discharging | – |
| `battery_max_soc` | Charge stop level (%) for the time to full | 100 |
| `battery_avg_minutes` | The calculated time uses the average battery power over the last N minutes (from Home Assistant history), so it doesn't jump with every reading. 0 = current value only | 30 |
| `battery_charge_efficiency`, `battery_discharge_efficiency` | Losses used in the calculated time | 0.95, 0.9 |
| `battery_positive` | `discharge` or `charge`: what a positive battery value means | `discharge` |
| `battery_invert` | Older option: `true` = `battery_positive: charge` | false |
| `battery_soc` | Battery state of charge (%) | – |
| `battery_time` | Helper/sensor with the time left until the battery reaches its reserve. Numeric in h (default), min, s or d, a timestamp (time when the reserve is reached), or a ready-made text. Shown right under the battery percentage, at the same size. Shows `sensor?` if the entity doesn't exist and `–` if it is unknown | – |
| `battery_reserve` | Battery reserve level in % (used with `battery_time_suffix` and the calculated time) | none |
| `battery_time_suffix` | Add "até X%" after the time (e.g. "3h20 até 15%") | false |
| `battery_time_only_discharging` | Show the time only while the battery is discharging | false |
| `grid_power` | Grid power sensor (**required**) | – |
| `grid_positive` | `import` or `export`: what a positive grid value means (see sign conventions) | `import` |
| `grid_invert` | Older option: `true` = `grid_positive: export` | false |
| `energy_today` | Daily consumption (kWh) | – |
| `cost_today` | Daily cost sensor, shown under the consumption (overrides the cost calculated from `price`) | – |
| `solar_today` | Daily solar production (kWh) | – |
| `import_today` | Daily energy imported from the grid (kWh or Wh) | – |
| `export_today` | Daily energy exported to the grid (kWh) | – |
| `price` | What you pay per kWh from the grid. Enables the calculated cost (imported × price, shown under the consumption when `cost_today` is not set) and the **Poupado** (saved) total: (consumption − imported) × price + exported × `export_price` | – |
| `export_price` | What you get per kWh exported | 0 |
| `currency` | Currency symbol for the calculated values | € |
| `energy_label`, `solar_label`, `grid_label`, `savings_label` | Footer labels | Consumo, Solar, Imp/Exp, Poupado |
| `energy_decimals` | Decimal places of the daily totals | 1 |
| `ignore_below` | Values up to this limit (kW) are still shown, but don't change colours or draw bands | 0.02 |
| `battery_deadband` | Separate limit for the battery only | same as `ignore_below` |
| `scale` | Band width in pixels per kW | 14 |
| `max_band` | Maximum band width in pixels | 44 |
| `band_ratio` | Maximum band width as a share of the diameter of the smallest circle it connects (0.2–1). Lower = thinner bands into the appliance circles | 0.75 |
| `weather_entity` | Weather entity for the icon next to "Solar" (current condition). `false` hides it | `weather.forecast_home` |
| `sun_entity` | Sun entity for the sun arc. `false` hides it | `sun.sun` |
| `useful_elevation` | Sun elevation (°) above which light counts as useful for production. Calculated from your Home Assistant latitude/longitude | 10 |
| `soc_low` / `soc_mid` | Battery colour limits (red below `soc_low`, yellow below `soc_mid`, green above) | 20 / 50 |
| `surplus_include_battery` | Count battery charging as surplus for the appliances | true |
| `title` | Title at the top of the card | none |
| `border` | Show the card border | false |
| `padding` | Inner spacing of the card (CSS) | `10px 12px` |
