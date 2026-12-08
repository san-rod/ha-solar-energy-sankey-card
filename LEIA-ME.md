# Energy Sankey Card v2: instalação e configuração

## Atualizar no GitHub e no HACS
1. No GitHub, abre o repositório `ha-solar-energy-sankey-card` e clica no ficheiro .js que já lá está.
2. Clica no lápis (Edit), apaga tudo, cola o conteúdo de `energy-sankey-card.js` e carrega em **Commit changes**. Mantém o nome do ficheiro.
3. Se usas releases: Releases > Draft a new release > tag `v2.0.0` > Publish release.
4. No Home Assistant: HACS > o cartão > ⋮ > Update information > Download (ou Redownload).
5. Limpa a cache: Ctrl+F5 no computador; na app, Settings > Companion app > Debugging > Reset frontend cache.
6. Edita o cartão no dashboard e substitui o YAML pelo de baixo.

## YAML
```yaml
type: custom:energy-sankey-card
solar_power: sensor.nrcuchf02a_all_pv_wattage
solar_max: 5
battery_power: sensor.bateria_potencia
battery_invert: true
battery_soc: sensor.nrcuchf02a_statement_of_charge
grid_power: sensor.shelly_meter_casa_channel_1_power
grid_invert: true
energy_today: sensor.nrcuchf02a_load_consumption_today
cost_today: sensor.custo_hoje
solar_today: sensor.nrcuchf02a_solar_energy_today
import_today: sensor.nrcuchf02a_import_from_grid_today_load_charging
export_today: sensor.nrcuchf02a_export_to_grid_today
appliances:
  - type: car
    power: 2.3
    # entity: sensor.SUBSTITUIR_carregador_potencia
  - type: washer
    power: 0.5
    # entity: sensor.SUBSTITUIR_maquina_roupa_potencia
  - type: dishwasher
    power: 1.2
    # entity: sensor.SUBSTITUIR_maquina_loica_potencia
  - type: water_heater
    power: 1.5
    # entity: sensor.SUBSTITUIR_cilindro_potencia
  - type: ac
    power: 1.0
    # entity: sensor.SUBSTITUIR_ac_potencia
```

## Eletrodomésticos
- `type`: car, washer, dishwasher, water_heater, ac (outro valor mostra uma tomada). Máximo 6.
- `power`: potência típica em kW. Serve para decidir se o excedente chega.
- `entity` (opcional): sensor de potência (W ou kW), ou um switch/binary_sensor (on = a trabalhar com a potência típica). Para ativar, tira o `#` e põe o nome do sensor.
- `on_threshold` (opcional): acima deste valor em kW conta como "a trabalhar" (por defeito 0,03).

Cores: azul com faixa = a trabalhar; amarelo = há excedente para ele; cinzento = não há.
Excedente = exportação para a rede + carga da bateria. Para contar só a exportação: `surplus_include_battery: false`.

## Outras opções
| Opção | Para quê | Por defeito |
|---|---|---|
| `load_power` | sensor do consumo da casa; sem ele, o cartão calcula-o | calculado |
| `scale` | píxeis de largura por kW nas faixas | 14 |
| `soc_low` / `soc_mid` | limites das cores da bateria | 20 / 50 |
| `energy_decimals` | casas decimais dos totais do dia | 1 |
| `title` | título no topo | sem título |
| `border` | mostrar a borda do cartão | false |
