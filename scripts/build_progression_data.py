#!/usr/bin/env python3
"""
Gera data/progression.json, data/monsters.json, data/zones.json e data/drops.json
a partir de data/pacing.json e data/balance.json (zero valores hardcoded no código).
"""
import json
import math
from pathlib import Path

OUT_DIR = Path("/home/user/web-export/data")
OUT_DIR.mkdir(parents=True, exist_ok=True)

with open(OUT_DIR / "pacing.json", "r", encoding="utf-8") as f:
    PACING = json.load(f)
with open(OUT_DIR / "balance.json", "r", encoding="utf-8") as f:
    BALANCE = json.load(f)

DF = BALANCE["damageFormula"]
DEF_CONST = float(DF.get("defConstant", 100))
PLAYER_ATK_INTERVAL = float(BALANCE["playerDefaults"].get("attackIntervalSec", 1.85))
STARTER_ZONE = BALANCE["starterZone"]

BASE_XP = float(PACING["xpCurve"]["baseXp"])
RAW_SEGMENTS = PACING["xpCurve"]["segments"]

# Encadeia multiplicadores continuamente em cada segmento de XP
XP_SEGMENTS = []
prev_mult = 1.0
prev_exp = float(RAW_SEGMENTS[0]["exponent"])
for idx, seg in enumerate(RAW_SEGMENTS):
    exp = float(seg["exponent"])
    if idx == 0:
        mult = 1.0
    else:
        boundary = float(max(1, int(seg["minLevel"]) - 1))
        mult = prev_mult * (boundary ** (prev_exp - exp))
    s_copy = dict(seg)
    s_copy["multiplier"] = mult
    XP_SEGMENTS.append(s_copy)
    prev_mult = mult
    prev_exp = exp


def xp_required(lv):
    if lv >= int(PACING["xpCurve"]["maxLevel"]):
        return 0
    for seg in XP_SEGMENTS:
        if seg["minLevel"] <= lv <= seg["maxLevel"]:
            return max(1, round(BASE_XP * seg["multiplier"] * (lv ** seg["exponent"])))
    last = XP_SEGMENTS[-1]
    return max(1, round(BASE_XP * last["multiplier"] * (lv ** last["exponent"])))


TIERS_DEF = [
    {
        "id": "easy",
        "name": "Fácil",
        "color": "#66bb6a",
        "minLevel": 1,
        "maxLevel": 100,
        "exponent": 1.50,
        "targetHours": "20–26h (1→100)",
        "expectedKillsPerHour": int(PACING["baseKillsPerHour"]),
        "combatTarget": BALANCE["tiers"]["easy"],
        "playerGrowth": {
            "hpPerLevel": BALANCE["tiers"]["easy"]["playerGrowth"]["hpPerLevel"],
            "cosmoPerLevel": BALANCE["tiers"]["easy"]["playerGrowth"]["cosmoPerLevel"],
            "atkPerLevel": BALANCE["tiers"]["easy"]["playerGrowth"]["atkPerLevel"],
            "defPerLevel": BALANCE["tiers"]["easy"]["playerGrowth"]["defPerLevel"],
            "hpRegenPctSafe": 0.08,
            "hpRegenPctWild": 0.007,
            "cosmoRegenPerSec": 5.0,
            "cosmoRegenPct": 0.018,
        },
        "deathPenalty": {
            "xpLossPct": 0.01,
            "goldLossPct": 0.0,
            "respawnRegion": "sanctuary_athena",
            "respawnX": 19,
            "respawnY": 20,
            "disableBotOnDeath": True,
        },
    },
    {
        "id": "medium",
        "name": "Média",
        "color": "#4fc3f7",
        "minLevel": 101,
        "maxLevel": 400,
        "exponent": 1.62,
        "targetHours": "150–250h",
        "expectedKillsPerHour": int(PACING["baseKillsPerHour"]),
        "combatTarget": BALANCE["tiers"]["medium"],
        "playerGrowth": {
            "hpPerLevel": BALANCE["tiers"]["medium"]["playerGrowth"]["hpPerLevel"],
            "cosmoPerLevel": BALANCE["tiers"]["medium"]["playerGrowth"]["cosmoPerLevel"],
            "atkPerLevel": BALANCE["tiers"]["medium"]["playerGrowth"]["atkPerLevel"],
            "defPerLevel": BALANCE["tiers"]["medium"]["playerGrowth"]["defPerLevel"],
            "hpRegenPctSafe": 0.08,
            "hpRegenPctWild": 0.006,
            "cosmoRegenPerSec": 7.0,
            "cosmoRegenPct": 0.018,
        },
        "deathPenalty": {
            "xpLossPct": 0.03,
            "goldLossPct": 0.01,
            "respawnRegion": "sanctuary_athena",
            "respawnX": 19,
            "respawnY": 20,
            "disableBotOnDeath": True,
        },
    },
    {
        "id": "hard",
        "name": "Difícil",
        "color": "#ffa726",
        "minLevel": 401,
        "maxLevel": 500,
        "exponent": 6.15,
        "targetHours": "150–250h",
        "expectedKillsPerHour": int(PACING["baseKillsPerHour"]),
        "combatTarget": BALANCE["tiers"]["hard"],
        "playerGrowth": {
            "hpPerLevel": BALANCE["tiers"]["hard"]["playerGrowth"]["hpPerLevel"],
            "cosmoPerLevel": BALANCE["tiers"]["hard"]["playerGrowth"]["cosmoPerLevel"],
            "atkPerLevel": BALANCE["tiers"]["hard"]["playerGrowth"]["atkPerLevel"],
            "defPerLevel": BALANCE["tiers"]["hard"]["playerGrowth"]["defPerLevel"],
            "hpRegenPctSafe": 0.08,
            "hpRegenPctWild": 0.005,
            "cosmoRegenPerSec": 9.0,
            "cosmoRegenPct": 0.018,
        },
        "deathPenalty": {
            "xpLossPct": 0.06,
            "goldLossPct": 0.02,
            "respawnRegion": "sanctuary_athena",
            "respawnX": 19,
            "respawnY": 20,
            "disableBotOnDeath": True,
        },
    },
    {
        "id": "extreme",
        "name": "Extrema",
        "color": "#ef5350",
        "minLevel": 501,
        "maxLevel": 600,
        "exponent": 4.45,
        "targetHours": "300h+",
        "expectedKillsPerHour": int(PACING["baseKillsPerHour"]),
        "combatTarget": BALANCE["tiers"]["extreme"],
        "playerGrowth": {
            "hpPerLevel": BALANCE["tiers"]["extreme"]["playerGrowth"]["hpPerLevel"],
            "cosmoPerLevel": BALANCE["tiers"]["extreme"]["playerGrowth"]["cosmoPerLevel"],
            "atkPerLevel": BALANCE["tiers"]["extreme"]["playerGrowth"]["atkPerLevel"],
            "defPerLevel": BALANCE["tiers"]["extreme"]["playerGrowth"]["defPerLevel"],
            "hpRegenPctSafe": 0.08,
            "hpRegenPctWild": 0.004,
            "cosmoRegenPerSec": 11.5,
            "cosmoRegenPct": 0.018,
        },
        "deathPenalty": {
            "xpLossPct": 0.10,
            "goldLossPct": 0.03,
            "respawnRegion": "sanctuary_athena",
            "respawnX": 19,
            "respawnY": 20,
            "disableBotOnDeath": True,
        },
    },
]

progression = {
    "version": "2.0.0",
    "maxLevel": int(PACING["xpCurve"]["maxLevel"]),
    "baseXp": BASE_XP,
    "baseKillsPerHour": int(PACING["baseKillsPerHour"]),
    "autoChainMultipliers": True,
    "xpSegments": XP_SEGMENTS,
    "combatBalance": {
        "armorTierMultipliers": [1.0, 1.12, 1.26, 1.42],
        "starBonusPerStar": 0.05,
        "ascensionBonusPerLevel": 0.08,
        "defConstant": DEF_CONST,
        "minDamage": int(DF.get("minDamage", 1)),
        "additiveMultipliers": True,
    },
    "tiers": TIERS_DEF,
    "levelDiffXpModifiers": PACING["levelDiffXpModifiers"],
    "skills": [
        {
            "slot": 0,
            "id": "signature",
            "name": "Golpe Assinatura",
            "unlockLevel": 1,
            "cost": 16,
            "cosmoPct": 0.10,
            "cooldown": 3.5,
            "baseMult": 2.4,
            "scalePerLevel": 0.0012,
            "range": 240,
            "type": "signature",
            "desc": "Técnica principal da constelação do Cavaleiro.",
        },
        {
            "slot": 1,
            "id": "cosmo_burst",
            "name": "Explosão de Cosmo",
            "unlockLevel": 25,
            "cost": 24,
            "cosmoPct": 0.15,
            "cooldown": 7.0,
            "baseMult": 2.9,
            "scalePerLevel": 0.0015,
            "range": 190,
            "type": "aoe",
            "desc": "Onda expansiva de Cosmo ao redor do Cavaleiro (Nv. 25+).",
        },
        {
            "slot": 2,
            "id": "athena_shield",
            "name": "Escudo de Atena",
            "unlockLevel": 60,
            "cost": 26,
            "cosmoPct": 0.17,
            "cooldown": 10.0,
            "baseMult": 0.0,
            "healPct": 0.35,
            "mitigation": 0.45,
            "duration": 6.0,
            "scalePerLevel": 0.0,
            "range": 0,
            "type": "shield",
            "desc": "Restaura HP e reduz dano recebido por 6s (Nv. 60+).",
        },
        {
            "slot": 3,
            "id": "seventh_sense",
            "name": "Sétimo Sentido",
            "unlockLevel": 150,
            "cost": 40,
            "cosmoPct": 0.22,
            "cooldown": 16.0,
            "baseMult": 1.8,
            "atkMult": 1.45,
            "speedMult": 1.25,
            "duration": 8.0,
            "scalePerLevel": 0.0018,
            "range": 210,
            "type": "buff",
            "desc": "Desperta o Sétimo Sentido, elevando ATK e velocidade (Nv. 150+).",
        },
        {
            "slot": 4,
            "id": "starlight_judgment",
            "name": "Julgamento Estelar",
            "unlockLevel": 320,
            "cost": 55,
            "cosmoPct": 0.25,
            "cooldown": 12.0,
            "baseMult": 3.8,
            "scalePerLevel": 0.0020,
            "range": 240,
            "type": "aoe",
            "desc": "Chuva cósmica de alta potência das Doze Casas (Nv. 320+).",
        },
        {
            "slot": 5,
            "id": "divine_big_bang",
            "name": "Big Bang Divino",
            "unlockLevel": 501,
            "cost": 75,
            "cosmoPct": 0.29,
            "cooldown": 18.0,
            "baseMult": 5.0,
            "scalePerLevel": 0.0025,
            "range": 260,
            "type": "aoe",
            "desc": "Impacto cósmico supremo despertado nos Elísios (Nv. 501+).",
        },
    ],
}

with open(OUT_DIR / "progression.json", "w", encoding="utf-8") as f:
    json.dump(progression, f, indent=2, ensure_ascii=False)


def tier_for(lv):
    return next(t for t in TIERS_DEF if t["minLevel"] <= lv <= t["maxLevel"])


def crafted_set_totals(lv):
    """Equipamento real do jogador: Set Inicial Pégaso (Lv 1–99) e Sets Craftados de 100 em 100 (Lv 100–600)."""
    if lv < 100:
        return {
            "eq_atk": 10.0,
            "eq_hp": 67.0,
            "eq_def": 5.0,
            "set_atk_pct": 0.10,
            "set_hp_pct": 0.08,
            "set_def_pct": 0.0,
        }
    if lv < 200:
        power_lv, s_atk, s_hp, s_def = 150, 0.12, 0.10, 0.22
    elif lv < 300:
        power_lv, s_atk, s_hp, s_def = 250, 0.14, 0.0, 0.0
    elif lv < 400:
        power_lv, s_atk, s_hp, s_def = 350, 0.0, 0.14, 0.16
    elif lv < 500:
        power_lv, s_atk, s_hp, s_def = 450, 0.18, 0.16, 0.0
    elif lv < 600:
        power_lv, s_atk, s_hp, s_def = 550, 0.22, 0.0, 0.18
    else:
        power_lv, s_atk, s_hp, s_def = 650, 0.37, 0.18, 0.0

    # Média realista de raridade no craft (~1.29: 70% incomum 1.22, 25% raro 1.48, 5% épico 1.82)
    r_mult = 1.29
    base_atk = max(4, round((4 + power_lv * 0.42) * r_mult))
    base_hp = max(20, round((20 + power_lv * 3.4) * r_mult))
    base_def = max(2, round((2 + power_lv * 0.16) * r_mult))
    # 5 peças com bônus sutis de chest/gauntlets/relic
    eq_atk = base_atk * 3 + round(base_atk * 1.15) + round(base_atk * 1.10)
    eq_hp = base_hp * 3 + round(base_hp * 1.15) + round(base_hp * 1.08)
    eq_def = base_def * 4 + round(base_def * 1.15)
    return {
        "eq_atk": float(eq_atk),
        "eq_hp": float(eq_hp),
        "eq_def": float(eq_def),
        "set_atk_pct": s_atk,
        "set_hp_pct": s_hp,
        "set_def_pct": s_def,
    }


def player_benchmark(lv):
    hp = 215.0
    atk = 18.0
    df = 8.0
    for n in range(2, lv + 1):
        g = tier_for(n)["playerGrowth"]
        hp += g["hpPerLevel"]
        atk += g["atkPerLevel"]
        df += g["defPerLevel"]

    t = tier_for(lv)
    g = t["playerGrowth"]
    up_lv = 1 if lv == 1 else max(1, round(lv * 0.5))
    gear = crafted_set_totals(lv)

    # Sem armadura por tier antigo — usa apenas estrelas + ascensão + bônus do set equipado
    star_bonus = min(6, lv // 90) * 0.05
    asc_bonus = (lv // 150) * 0.08
    add_atk_mult = 1.0 + star_bonus + asc_bonus + gear["set_atk_pct"]
    add_hp_mult = 1.0 + star_bonus + asc_bonus + gear["set_hp_pct"]
    add_def_mult = 1.0 + (star_bonus * 0.5) + asc_bonus + gear["set_def_pct"]

    raw_atk = atk + (up_lv - 1) * (g["atkPerLevel"] * 0.45) + gear["eq_atk"]
    raw_hp = hp + (up_lv - 1) * (g["hpPerLevel"] * 0.45) + gear["eq_hp"]
    raw_def = df + (up_lv - 1) * (g["defPerLevel"] * 0.45) + gear["eq_def"]

    return (
        round(raw_atk * add_atk_mult),
        round(raw_def * add_def_mult),
        round(raw_hp * add_hp_mult),
    )


def calc_dmg(atk, df):
    return max(1.0, float(atk) * (DEF_CONST / (DEF_CONST + float(df))))


def solve_atk_for_dmg(desired_dmg, target_def):
    return max(4, round(float(desired_dmg) * (DEF_CONST + float(target_def)) / DEF_CONST))


def mob_xp_for_level(lv, role="regular"):
    if lv <= 2:
        base = 8
    elif lv <= 4:
        base = 14
    elif lv <= 7:
        base = 22
    elif lv <= 10:
        base = 35
    elif lv <= 14:
        base = 55
    elif lv <= 100:
        base = round(55 * ((lv / 11.0) ** 1.05))
    elif lv <= 400:
        base = round(55 * ((100 / 11.0) ** 1.05) * ((lv / 100.0) ** 1.25))
    elif lv <= 500:
        base = round(55 * ((100 / 11.0) ** 1.05) * ((400 / 100.0) ** 1.25) * ((lv / 400.0) ** 1.35))
    else:
        base = round(55 * ((100 / 11.0) ** 1.05) * ((400 / 100.0) ** 1.25) * ((500 / 400.0) ** 1.35) * ((lv / 500.0) ** 1.45))
    if role == "miniboss":
        return round(base * 2.8)
    if role == "boss":
        return round(base * 4.5)
    return base


def derive_monster_stats(lv, role="regular", region_id="death_forest"):
    p_atk, p_def, p_hp = player_benchmark(lv)
    tier = tier_for(lv)
    ct = tier["combatTarget"]
    is_boss = role == "boss"
    is_mini = role == "miniboss"
    is_map1 = region_id == "sanctuary_athena"

    if is_map1:
        cap_pct = float(STARTER_ZONE["maxHitPctHp"])
    elif is_boss or is_mini:
        cap_pct = float(ct["bossMaxHitPctHp"])
    else:
        cap_pct = float(ct["maxHitPctHp"])

    atk_interval = float(ct["bossAttackIntervalSec"] if (is_boss or is_mini) else ct["mobAttackIntervalSec"])
    # TTK alvo fluido: 6.2-8.2s regulares; ~12s mini-boss; ~16-18s boss
    base_ttk = float(ct["ttkTargetSec"])
    if is_boss:
        ttk_target = min(20.0, base_ttk * 2.15)
    elif is_mini:
        ttk_target = min(14.5, base_ttk * 1.55)
    else:
        ttk_target = max(6.2, min(8.4, base_ttk))

    # TTD alvo mínimo >= 38s
    base_ttd = max(38.0, float(ct["ttdTargetSec"]))
    if is_boss:
        ttd_target = max(36.0, base_ttd * 0.85)
    elif is_mini:
        ttd_target = max(38.0, base_ttd * 0.90)
    else:
        ttd_target = base_ttd

    hits_to_kill = ttk_target / PLAYER_ATK_INTERVAL
    hits_to_die = max(6.0, ttd_target / atk_interval)
    target_hit_pct = min(cap_pct / 1.16, 1.0 / hits_to_die)
    # DEF do monstro controlada para evitar lutas arrastadas e manter ATK do monstro realista
    m_def = max(2, min(420, round(p_def * (0.45 if is_boss else 0.38 if is_mini else 0.30))))

    player_hit = calc_dmg(p_atk, m_def)
    m_hp = max(30, round(player_hit * hits_to_kill))
    m_atk = solve_atk_for_dmg(p_hp * target_hit_pct, p_def)

    return {
        "hp": m_hp,
        "atk": m_atk,
        "def": m_def,
        "attackIntervalSec": atk_interval,
    }


# --- MONSTROS POR MAPA (1 a 600 contínuo) ---
# Mapa 1 (Santuário de Atena Nv 1-15) usa valores exatos da especificação:
MAP1_EXACT = [
    {
        "id": "m_map1_01", "name": "Soldado Aprendiz", "regionId": "sanctuary_athena",
        "regionName": "Santuário de Atena", "level": 1, "hp": 40, "atk": 5, "dmgRange": [3, 6],
        "def": 0, "attackIntervalSec": 2.0, "xpBase": 8, "goldBase": 8,
        "sprite": {"sheetKey": None, "enemyRow": 0}, "behavior": "patrol",
        "isBoss": False, "isMiniBoss": False, "respawnSec": 16,
        "patrolRadiusTiles": 2.5, "aggroRadiusTiles": 3.5, "dropTableId": "mob_map1",
    },
    {
        "id": "m_map1_02", "name": "Guarda de Treino", "regionId": "sanctuary_athena",
        "regionName": "Santuário de Atena", "level": 3, "hp": 55, "atk": 7, "dmgRange": [5, 9],
        "def": 1, "attackIntervalSec": 2.0, "xpBase": 14, "goldBase": 13,
        "sprite": {"sheetKey": None, "enemyRow": 0}, "behavior": "patrol",
        "isBoss": False, "isMiniBoss": False, "respawnSec": 18,
        "patrolRadiusTiles": 2.5, "aggroRadiusTiles": 4.0, "dropTableId": "mob_map1",
    },
    {
        "id": "m_map1_03", "name": "Soldado do Santuário", "regionId": "sanctuary_athena",
        "regionName": "Santuário de Atena", "level": 5, "hp": 90, "atk": 10, "dmgRange": [7, 12],
        "def": 3, "attackIntervalSec": 2.0, "xpBase": 22, "goldBase": 19,
        "sprite": {"sheetKey": None, "enemyRow": 0}, "behavior": "patrol",
        "isBoss": False, "isMiniBoss": False, "respawnSec": 20,
        "patrolRadiusTiles": 3.0, "aggroRadiusTiles": 4.2, "dropTableId": "mob_map1",
    },
    {
        "id": "m_map1_04", "name": "Soldado Veterano", "regionId": "sanctuary_athena",
        "regionName": "Santuário de Atena", "level": 8, "hp": 140, "atk": 13, "dmgRange": [10, 16],
        "def": 5, "attackIntervalSec": 2.0, "xpBase": 35, "goldBase": 28,
        "sprite": {"sheetKey": None, "enemyRow": 2}, "behavior": "patrol",
        "isBoss": False, "isMiniBoss": False, "respawnSec": 24,
        "patrolRadiusTiles": 3.0, "aggroRadiusTiles": 4.5, "dropTableId": "mob_map1",
    },
    {
        "id": "m_map1_05", "name": "Guardião Menor", "regionId": "sanctuary_athena",
        "regionName": "Santuário de Atena", "level": 11, "hp": 220, "atk": 17, "dmgRange": [13, 20],
        "def": 8, "attackIntervalSec": 2.0, "xpBase": 55, "goldBase": 42,
        "sprite": {"sheetKey": None, "enemyRow": 1}, "behavior": "aggressive",
        "isBoss": False, "isMiniBoss": False, "respawnSec": 28,
        "patrolRadiusTiles": 3.5, "aggroRadiusTiles": 5.0, "dropTableId": "mob_map1",
    },
    {
        "id": "m_map1_mb1", "name": "Capitão da Guarda", "regionId": "sanctuary_athena",
        "regionName": "Santuário de Atena", "level": 15, "hp": 900, "atk": 25, "dmgRange": [20, 30],
        "def": 12, "attackIntervalSec": 1.8, "xpBase": 400, "goldBase": 180,
        "sprite": {"sheetKey": None, "enemyRow": 4}, "behavior": "boss",
        "isBoss": False, "isMiniBoss": True, "respawnSec": 38,
        "patrolRadiusTiles": 2.5, "aggroRadiusTiles": 5.5, "dropTableId": "miniboss_map1",
    },
]

OTHER_MAPS_ROSTER = [
    ("death_forest", "Rodório & Vila de Jamiel", "map2", [
        ("Soldado Negro Batedor", 16, 1, "black_knight", "patrol", "regular", 17),
        ("Bandido de Rodório", 20, 0, None, "patrol", "regular", 19),
        ("Lobo da Montanha", 24, 5, None, "aggressive", "regular", 21),
        ("Discípulo Renegado", 28, 2, None, "aggressive", "regular", 24),
        ("Sentinela de Jamiel", 31, 3, None, "aggressive", "regular", 26),
        ("Líder dos Bandidos", 32, 1, "black_knight", "boss", "miniboss", 34),
        ("Espectro da Névoa", 34, 2, None, "aggressive", "regular", 28),
        ("Mestre Negro de Jamiel", 35, 4, None, "boss", "boss", 40),
    ]),
    ("asgard", "Terras Gélidas de Asgard", "map3", [
        ("Guerreiro Nórdico", 37, 0, None, "patrol", "regular", 18),
        ("Lobo Glacial", 42, 5, None, "aggressive", "regular", 20),
        ("Caçador de Asgard", 47, 2, None, "aggressive", "regular", 22),
        ("Valquíria das Neves", 51, 3, None, "aggressive", "regular", 25),
        ("Berserker do Norte", 55, 1, "black_knight", "aggressive", "regular", 27),
        ("Jarl de Fenrir", 56, 5, None, "boss", "miniboss", 36),
        ("Golem de Gelo", 58, 4, None, "aggressive", "regular", 30),
        ("Guardião de Odin", 60, 4, None, "boss", "boss", 40),
    ]),
    ("queen_island", "Ilha da Rainha da Morte & Templo do Mar", "map4", [
        ("Acólito das Chamas", 63, 2, None, "patrol", "regular", 18),
        ("Cavaleiro Negro de Elite", 70, 1, "black_knight", "aggressive", "regular", 21),
        ("Mariner do Templo", 77, 0, None, "aggressive", "regular", 24),
        ("Sereia Sombria", 84, 3, None, "aggressive", "regular", 26),
        ("Comandante do Mar", 88, 4, None, "boss", "miniboss", 35),
        ("Guardião do Mar", 91, 5, None, "aggressive", "regular", 28),
        ("General da Ilha", 95, 1, "black_knight", "boss", "miniboss", 36),
        ("Espectro Vulcânico", 97, 2, None, "aggressive", "regular", 30),
        ("Mestre da Ilha Negra", 100, 4, "black_knight", "boss", "boss", 40),
    ]),
    ("secret_cavern", "Caverna Secreta & Abismo", "map5", [
        ("Espectro da Cripta", 108, 2, None, "patrol", "regular", 18),
        ("Marina de Poseidon", 128, 0, None, "aggressive", "regular", 20),
        ("Cérbero Sombrio", 150, 5, None, "aggressive", "regular", 22),
        ("Guardião do Abismo", 175, 4, None, "boss", "miniboss", 35),
        ("Cavaleiro Negro Abissal", 192, 1, "black_knight", "aggressive", "regular", 25),
        ("Oráculo Subterrâneo", 214, 3, None, "aggressive", "regular", 28),
        ("Cérbero Alfa", 225, 5, None, "boss", "miniboss", 36),
        ("Colosso das Profundezas", 238, 4, None, "aggressive", "regular", 30),
        ("Sacerdotisa do Abismo", 250, 3, None, "boss", "boss", 40),
    ]),
    ("twelve_houses", "Doze Casas do Zodíaco", "map6", [
        ("Guardião de Áries", 262, 1, None, "patrol", "regular", 19),
        ("Cavaleiro de Bronze Renegado", 290, 0, None, "aggressive", "regular", 22),
        ("Sentinela de Leão", 318, 1, "black_knight", "aggressive", "regular", 24),
        ("Guardião de Touro", 340, 4, None, "boss", "miniboss", 36),
        ("Espectro de Gêmeos", 368, 3, None, "aggressive", "regular", 26),
        ("Sacerdote de Virgem", 395, 2, None, "aggressive", "regular", 28),
        ("Ilusão de Gêmeos", 412, 3, None, "boss", "miniboss", 38),
        ("Templário Dourado", 435, 1, "black_knight", "aggressive", "regular", 30),
        ("Avatar do Grande Mestre", 450, 4, None, "boss", "boss", 40),
    ]),
    ("elysium", "Campos Elísios", "map7", [
        ("Espectro Celestial", 462, 2, None, "aggressive", "regular", 20),
        ("Arauto de Hypnos", 485, 5, None, "aggressive", "regular", 23),
        ("Guardião de Thanatos", 510, 3, None, "aggressive", "regular", 25),
        ("Juiz do Submundo", 535, 1, "black_knight", "boss", "miniboss", 36),
        ("Cavaleiro das Sombras Divinas", 554, 1, "black_knight", "aggressive", "regular", 28),
        ("Serafim Caído", 572, 3, None, "aggressive", "regular", 30),
        ("Comandante de Hades", 580, 4, None, "boss", "miniboss", 38),
        ("Titã dos Elísios", 590, 5, None, "aggressive", "regular", 32),
        ("Aspecto de Hades", 600, 4, None, "boss", "boss", 40),
    ]),
]

monsters_list = list(MAP1_EXACT)

for reg_id, reg_name, map_tag, roster in OTHER_MAPS_ROSTER:
    for idx, (m_name, lv, row, sheet, behavior, role, resp_sec) in enumerate(roster):
        st = derive_monster_stats(lv, role=role, region_id=reg_id)
        tier = tier_for(lv)
        xp_base = mob_xp_for_level(lv, role=role)
        tier_gold_mult = {"easy": 1.0, "medium": 1.35, "hard": 1.7, "extreme": 2.1}[tier["id"]]
        role_gold_mult = 2.8 if role == "boss" else (1.9 if role == "miniboss" else 1.0)
        gold_base = max(14, round((12 + lv * 4.2) * tier_gold_mult * role_gold_mult))

        is_boss = role == "boss"
        is_mini = role == "miniboss"
        drop_id = f"boss_{map_tag}" if is_boss else (f"miniboss_{map_tag}" if is_mini else f"mob_{map_tag}")
        aggro_r = 5.5 if (is_boss or is_mini) else round(3.8 + min(2.0, lv / 120.0), 1)
        patrol_r = 2.5 if is_boss else 3.0

        monsters_list.append({
            "id": f"m_{map_tag}_{idx + 1:02d}",
            "name": m_name,
            "regionId": reg_id,
            "regionName": reg_name,
            "level": lv,
            "hp": st["hp"],
            "atk": st["atk"],
            "def": st["def"],
            "attackIntervalSec": st["attackIntervalSec"],
            "xpBase": xp_base,
            "goldBase": gold_base,
            "sprite": {"sheetKey": sheet, "enemyRow": row},
            "behavior": behavior,
            "isBoss": is_boss,
            "isMiniBoss": is_mini,
            "respawnSec": resp_sec,
            "patrolRadiusTiles": patrol_r,
            "aggroRadiusTiles": aggro_r,
            "dropTableId": drop_id,
        })

monsters_doc = {
    "version": "2.0.0",
    "maxLevel": 600,
    "areas": {
        b["regionId"]: {
            "order": b["order"],
            "name": b["name"],
            "minLevel": b["minLevel"],
            "maxLevel": b["maxLevel"],
            "recommendedExitLevel": b["recommendedExitLevel"],
            "maxActiveMonsters": int(PACING["targets"]["spawning"]["globalActiveMonsterCap"]),
            "respawnMultiplier": 1.0,
        }
        for b in PACING["mapBands"]
    },
    "monsters": monsters_list,
}

with open(OUT_DIR / "monsters.json", "w", encoding="utf-8") as f:
    json.dump(monsters_doc, f, indent=2, ensure_ascii=False)

# --- ZONES.JSON (Tibia-style: 4 zonas de 44-56 monstros por mapa) ---
zones_doc = {
    "version": "2.0.0",
    "globalConfig": {
        "globalActiveMonsterCap": int(PACING["targets"]["spawning"]["globalActiveMonsterCap"]),
        "cullUpdateRadiusTiles": int(PACING["targets"]["spawning"]["cullUpdateRadiusTiles"]),
        "cullRenderRadiusTiles": int(PACING["targets"]["spawning"]["cullRenderRadiusTiles"]),
        "safePlayerRadiusTiles": int(PACING["targets"]["spawning"]["safePlayerRadiusTiles"]),
        "maxSimultaneousAttackers": int(PACING["targets"]["combat"]["maxSimultaneousAttackers"]),
        "respawnSecMin": int(PACING["targets"]["spawning"]["respawnSecMin"]),
        "respawnSecMax": int(PACING["targets"]["spawning"]["respawnSecMax"]),
    },
    "maps": {
        "sanctuary_athena": {
            "name": "Santuário de Atena",
            "zones": [
                {
                    "id": "sanc_west_academy",
                    "name": "Pátio de Treino Oeste",
                    "levelRange": [1, 3],
                    "targetCount": 44,
                    "bounds": [{"x0": 2, "y0": 14, "x1": 9, "y1": 25}, {"x0": 2, "y0": 28, "x1": 14, "y1": 68}],
                    "patrolRadiusTiles": 2.5,
                    "aggroRadiusTiles": 3.5,
                    "respawnSec": [15, 20],
                    "composition": [
                        {"monsterId": "m_map1_01", "weight": 62},
                        {"monsterId": "m_map1_02", "weight": 38},
                    ],
                },
                {
                    "id": "sanc_east_fields",
                    "name": "Campos Externos Leste",
                    "levelRange": [3, 6],
                    "targetCount": 56,
                    "bounds": [{"x0": 34, "y0": 4, "x1": 62, "y1": 34}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 4.2,
                    "respawnSec": [17, 24],
                    "composition": [
                        {"monsterId": "m_map1_02", "weight": 42},
                        {"monsterId": "m_map1_03", "weight": 58},
                    ],
                },
                {
                    "id": "sanc_south_woods",
                    "name": "Bosque Sul do Santuário",
                    "levelRange": [6, 11],
                    "targetCount": 54,
                    "bounds": [{"x0": 16, "y0": 36, "x1": 62, "y1": 68}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 4.5,
                    "respawnSec": [20, 28],
                    "composition": [
                        {"monsterId": "m_map1_03", "weight": 25},
                        {"monsterId": "m_map1_04", "weight": 48},
                        {"monsterId": "m_map1_05", "weight": 27},
                    ],
                },
                {
                    "id": "sanc_far_frontier",
                    "name": "Fronteira Leste & Posto Avançado",
                    "levelRange": [8, 15],
                    "targetCount": 48,
                    "bounds": [{"x0": 64, "y0": 5, "x1": 93, "y1": 67}],
                    "patrolRadiusTiles": 3.5,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [24, 38],
                    "composition": [
                        {"monsterId": "m_map1_04", "weight": 45},
                        {"monsterId": "m_map1_05", "weight": 55},
                    ],
                    "fixedSpawns": [
                        {"monsterId": "m_map1_mb1", "count": 2},
                    ],
                },
            ],
        },
        "death_forest": {
            "name": "Rodório & Vila de Jamiel",
            "zones": [
                {
                    "id": "df_rodorio_gate",
                    "name": "Entrada de Rodório",
                    "levelRange": [15, 22],
                    "targetCount": 46,
                    "bounds": [{"x0": 6, "y0": 4, "x1": 34, "y1": 30}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 4.2,
                    "respawnSec": [16, 24],
                    "composition": [
                        {"monsterId": "m_map2_01", "weight": 55},
                        {"monsterId": "m_map2_02", "weight": 45},
                    ],
                },
                {
                    "id": "df_mountain_trails",
                    "name": "Trilhas da Montanha",
                    "levelRange": [22, 29],
                    "targetCount": 50,
                    "bounds": [{"x0": 6, "y0": 32, "x1": 45, "y1": 64}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 4.5,
                    "respawnSec": [18, 26],
                    "composition": [
                        {"monsterId": "m_map2_02", "weight": 25},
                        {"monsterId": "m_map2_03", "weight": 45},
                        {"monsterId": "m_map2_04", "weight": 30},
                    ],
                },
                {
                    "id": "df_jamiel_ruins",
                    "name": "Ruínas de Jamiel",
                    "levelRange": [28, 33],
                    "targetCount": 50,
                    "bounds": [{"x0": 36, "y0": 4, "x1": 64, "y1": 34}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 4.8,
                    "respawnSec": [20, 32],
                    "composition": [
                        {"monsterId": "m_map2_04", "weight": 45},
                        {"monsterId": "m_map2_05", "weight": 55},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map2_06", "count": 2}],
                },
                {
                    "id": "df_jamiel_sanctum",
                    "name": "Santuário Oculto de Jamiel",
                    "levelRange": [31, 35],
                    "targetCount": 46,
                    "bounds": [{"x0": 47, "y0": 35, "x1": 86, "y1": 64}, {"x0": 66, "y0": 4, "x1": 86, "y1": 34}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [24, 40],
                    "composition": [
                        {"monsterId": "m_map2_05", "weight": 45},
                        {"monsterId": "m_map2_07", "weight": 55},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map2_08", "count": 1}],
                },
            ],
        },
        "asgard": {
            "name": "Terras Gélidas de Asgard",
            "zones": [
                {
                    "id": "asg_ice_pass",
                    "name": "Desfiladeiro Gelado",
                    "levelRange": [35, 43],
                    "targetCount": 46,
                    "bounds": [{"x0": 6, "y0": 4, "x1": 34, "y1": 31}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 4.4,
                    "respawnSec": [17, 25],
                    "composition": [
                        {"monsterId": "m_map3_01", "weight": 55},
                        {"monsterId": "m_map3_02", "weight": 45},
                    ],
                },
                {
                    "id": "asg_fenrir_woods",
                    "name": "Bosque de Fenrir",
                    "levelRange": [42, 50],
                    "targetCount": 50,
                    "bounds": [{"x0": 6, "y0": 33, "x1": 45, "y1": 64}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 4.8,
                    "respawnSec": [19, 28],
                    "composition": [
                        {"monsterId": "m_map3_02", "weight": 40},
                        {"monsterId": "m_map3_03", "weight": 60},
                    ],
                },
                {
                    "id": "asg_snow_wall",
                    "name": "Muralha das Neves",
                    "levelRange": [49, 57],
                    "targetCount": 50,
                    "bounds": [{"x0": 36, "y0": 4, "x1": 64, "y1": 34}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [22, 34],
                    "composition": [
                        {"monsterId": "m_map3_04", "weight": 55},
                        {"monsterId": "m_map3_05", "weight": 45},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map3_06", "count": 2}],
                },
                {
                    "id": "asg_valhalla",
                    "name": "Altar de Valhalla",
                    "levelRange": [55, 60],
                    "targetCount": 46,
                    "bounds": [{"x0": 47, "y0": 35, "x1": 86, "y1": 64}, {"x0": 66, "y0": 4, "x1": 86, "y1": 34}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.2,
                    "respawnSec": [24, 40],
                    "composition": [
                        {"monsterId": "m_map3_05", "weight": 45},
                        {"monsterId": "m_map3_07", "weight": 55},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map3_08", "count": 1}],
                },
            ],
        },
        "queen_island": {
            "name": "Ilha da Rainha da Morte & Templo do Mar",
            "zones": [
                {
                    "id": "qi_volcanic_shore",
                    "name": "Costa Vulcânica",
                    "levelRange": [60, 72],
                    "targetCount": 48,
                    "bounds": [{"x0": 6, "y0": 4, "x1": 34, "y1": 32}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 4.5,
                    "respawnSec": [18, 26],
                    "composition": [
                        {"monsterId": "m_map4_01", "weight": 55},
                        {"monsterId": "m_map4_02", "weight": 45},
                    ],
                },
                {
                    "id": "qi_sea_temple",
                    "name": "Templo do Mar",
                    "levelRange": [72, 85],
                    "targetCount": 52,
                    "bounds": [{"x0": 6, "y0": 34, "x1": 46, "y1": 66}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 4.8,
                    "respawnSec": [20, 30],
                    "composition": [
                        {"monsterId": "m_map4_03", "weight": 52},
                        {"monsterId": "m_map4_04", "weight": 48},
                    ],
                },
                {
                    "id": "qi_coral_abyss",
                    "name": "Abismo Submerso",
                    "levelRange": [84, 94],
                    "targetCount": 52,
                    "bounds": [{"x0": 36, "y0": 4, "x1": 65, "y1": 34}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [22, 35],
                    "composition": [
                        {"monsterId": "m_map4_04", "weight": 40},
                        {"monsterId": "m_map4_06", "weight": 60},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map4_05", "count": 2}],
                },
                {
                    "id": "qi_black_crater",
                    "name": "Cratera da Rainha Negra",
                    "levelRange": [92, 100],
                    "targetCount": 48,
                    "bounds": [{"x0": 48, "y0": 35, "x1": 88, "y1": 66}, {"x0": 67, "y0": 4, "x1": 88, "y1": 34}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.5,
                    "respawnSec": [25, 40],
                    "composition": [
                        {"monsterId": "m_map4_06", "weight": 40},
                        {"monsterId": "m_map4_08", "weight": 60},
                    ],
                    "fixedSpawns": [
                        {"monsterId": "m_map4_07", "count": 2},
                        {"monsterId": "m_map4_09", "count": 1},
                    ],
                },
            ],
        },
        "secret_cavern": {
            "name": "Caverna Secreta & Abismo",
            "zones": [
                {
                    "id": "sc_crypt_entry",
                    "name": "Entrada da Cripta",
                    "levelRange": [100, 140],
                    "targetCount": 45,
                    "bounds": [{"x0": 3, "y0": 5, "x1": 38, "y1": 30}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 4.8,
                    "respawnSec": [18, 28],
                    "composition": [
                        {"monsterId": "m_map5_01", "weight": 52},
                        {"monsterId": "m_map5_02", "weight": 48},
                    ],
                },
                {
                    "id": "sc_dark_galeries",
                    "name": "Galerias de Poseidon",
                    "levelRange": [140, 185],
                    "targetCount": 48,
                    "bounds": [{"x0": 3, "y0": 32, "x1": 42, "y1": 62}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [20, 32],
                    "composition": [
                        {"monsterId": "m_map5_02", "weight": 35},
                        {"monsterId": "m_map5_03", "weight": 65},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map5_04", "count": 2}],
                },
                {
                    "id": "sc_abyss_chasm",
                    "name": "Fenda Abissal",
                    "levelRange": [185, 228],
                    "targetCount": 48,
                    "bounds": [{"x0": 40, "y0": 4, "x1": 84, "y1": 32}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 5.2,
                    "respawnSec": [22, 35],
                    "composition": [
                        {"monsterId": "m_map5_05", "weight": 55},
                        {"monsterId": "m_map5_06", "weight": 45},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map5_07", "count": 2}],
                },
                {
                    "id": "sc_deep_altar",
                    "name": "Santuário da Sacerdotisa",
                    "levelRange": [225, 250],
                    "targetCount": 45,
                    "bounds": [{"x0": 44, "y0": 34, "x1": 84, "y1": 62}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.5,
                    "respawnSec": [26, 40],
                    "composition": [
                        {"monsterId": "m_map5_06", "weight": 35},
                        {"monsterId": "m_map5_08", "weight": 65},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map5_09", "count": 1}],
                },
            ],
        },
        "twelve_houses": {
            "name": "Doze Casas do Zodíaco",
            "zones": [
                {
                    "id": "th_aries_hall",
                    "name": "Câmara de Áries",
                    "levelRange": [250, 310],
                    "targetCount": 44,
                    "bounds": [{"x0": 10, "y0": 53, "x1": 77, "y1": 65}],
                    "patrolRadiusTiles": 2.8,
                    "aggroRadiusTiles": 4.8,
                    "respawnSec": [20, 30],
                    "composition": [
                        {"monsterId": "m_map6_01", "weight": 52},
                        {"monsterId": "m_map6_02", "weight": 48},
                    ],
                },
                {
                    "id": "th_taurus_hall",
                    "name": "Câmara de Touro & Leão",
                    "levelRange": [310, 360],
                    "targetCount": 46,
                    "bounds": [{"x0": 10, "y0": 37, "x1": 77, "y1": 49}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [22, 34],
                    "composition": [
                        {"monsterId": "m_map6_02", "weight": 35},
                        {"monsterId": "m_map6_03", "weight": 65},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map6_04", "count": 2}],
                },
                {
                    "id": "th_gemini_hall",
                    "name": "Câmara de Gêmeos & Virgem",
                    "levelRange": [360, 420],
                    "targetCount": 46,
                    "bounds": [{"x0": 10, "y0": 21, "x1": 77, "y1": 33}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.2,
                    "respawnSec": [24, 36],
                    "composition": [
                        {"monsterId": "m_map6_05", "weight": 52},
                        {"monsterId": "m_map6_06", "weight": 48},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map6_07", "count": 2}],
                },
                {
                    "id": "th_pope_chamber",
                    "name": "Salão do Grande Mestre",
                    "levelRange": [420, 450],
                    "targetCount": 44,
                    "bounds": [{"x0": 10, "y0": 5, "x1": 77, "y1": 17}],
                    "patrolRadiusTiles": 2.8,
                    "aggroRadiusTiles": 5.5,
                    "respawnSec": [28, 40],
                    "composition": [
                        {"monsterId": "m_map6_06", "weight": 35},
                        {"monsterId": "m_map6_08", "weight": 65},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map6_09", "count": 1}],
                },
            ],
        },
        "elysium": {
            "name": "Campos Elísios",
            "zones": [
                {
                    "id": "ely_outer_gardens",
                    "name": "Jardins Celestiais",
                    "levelRange": [450, 495],
                    "targetCount": 45,
                    "bounds": [{"x0": 6, "y0": 4, "x1": 34, "y1": 31}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.0,
                    "respawnSec": [20, 30],
                    "composition": [
                        {"monsterId": "m_map7_01", "weight": 52},
                        {"monsterId": "m_map7_02", "weight": 48},
                    ],
                },
                {
                    "id": "ely_sleep_temple",
                    "name": "Templo de Hypnos & Thanatos",
                    "levelRange": [495, 545],
                    "targetCount": 50,
                    "bounds": [{"x0": 6, "y0": 33, "x1": 45, "y1": 64}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 5.2,
                    "respawnSec": [24, 35],
                    "composition": [
                        {"monsterId": "m_map7_02", "weight": 35},
                        {"monsterId": "m_map7_03", "weight": 65},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map7_04", "count": 2}],
                },
                {
                    "id": "ely_divine_shadow",
                    "name": "Bosque das Sombras Divinas",
                    "levelRange": [545, 580],
                    "targetCount": 50,
                    "bounds": [{"x0": 36, "y0": 4, "x1": 64, "y1": 34}],
                    "patrolRadiusTiles": 3.2,
                    "aggroRadiusTiles": 5.4,
                    "respawnSec": [26, 38],
                    "composition": [
                        {"monsterId": "m_map7_05", "weight": 55},
                        {"monsterId": "m_map7_06", "weight": 45},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map7_07", "count": 2}],
                },
                {
                    "id": "ely_hades_mausoleum",
                    "name": "Mausoléu de Hades",
                    "levelRange": [580, 600],
                    "targetCount": 45,
                    "bounds": [{"x0": 47, "y0": 35, "x1": 86, "y1": 64}, {"x0": 66, "y0": 4, "x1": 86, "y1": 34}],
                    "patrolRadiusTiles": 3.0,
                    "aggroRadiusTiles": 5.8,
                    "respawnSec": [28, 40],
                    "composition": [
                        {"monsterId": "m_map7_06", "weight": 35},
                        {"monsterId": "m_map7_08", "weight": 65},
                    ],
                    "fixedSpawns": [{"monsterId": "m_map7_09", "count": 1}],
                },
            ],
        },
    },
}

with open(OUT_DIR / "zones.json", "w", encoding="utf-8") as f:
    json.dump(zones_doc, f, indent=2, ensure_ascii=False)

# --- DROPS.JSON (tabelas por mapa + preços escalados + garantia em mini-boss/boss) ---
MAP_DROP_PROFILES = [
    ("map1", "Santuário", "hp_pot_s", "cosmo_pot_s", 0.16, 0.12, 0.22,
     {"common": 58, "uncommon": 30, "rare": 11, "epic": 1, "gold": 0},
     {"common": 0, "uncommon": 25, "rare": 60, "epic": 14, "gold": 1},
     {"common": 0, "uncommon": 5, "rare": 55, "epic": 35, "gold": 5}),
    ("map2", "Rodório", "hp_pot_s", "cosmo_pot_s", 0.18, 0.14, 0.22,
     {"common": 50, "uncommon": 32, "rare": 14, "epic": 4, "gold": 0},
     {"common": 0, "uncommon": 20, "rare": 56, "epic": 21, "gold": 3},
     {"common": 0, "uncommon": 0, "rare": 45, "epic": 45, "gold": 10}),
    ("map3", "Asgard", "hp_pot_m", "cosmo_pot_m", 0.18, 0.14, 0.23,
     {"common": 42, "uncommon": 34, "rare": 18, "epic": 5, "gold": 1},
     {"common": 0, "uncommon": 15, "rare": 52, "epic": 28, "gold": 5},
     {"common": 0, "uncommon": 0, "rare": 35, "epic": 50, "gold": 15}),
    ("map4", "Ilha Negra", "hp_pot_m", "cosmo_pot_m", 0.20, 0.16, 0.24,
     {"common": 35, "uncommon": 35, "rare": 21, "epic": 7, "gold": 2},
     {"common": 0, "uncommon": 10, "rare": 48, "epic": 34, "gold": 8},
     {"common": 0, "uncommon": 0, "rare": 28, "epic": 52, "gold": 20}),
    ("map5", "Abismo", "hp_pot_m", "cosmo_pot_m", 0.22, 0.18, 0.25,
     {"common": 28, "uncommon": 34, "rare": 25, "epic": 10, "gold": 3},
     {"common": 0, "uncommon": 5, "rare": 42, "epic": 40, "gold": 13},
     {"common": 0, "uncommon": 0, "rare": 20, "epic": 54, "gold": 26}),
    ("map6", "Doze Casas", "hp_pot_m", "cosmo_pot_m", 0.24, 0.20, 0.26,
     {"common": 20, "uncommon": 32, "rare": 28, "epic": 15, "gold": 5},
     {"common": 0, "uncommon": 0, "rare": 36, "epic": 46, "gold": 18},
     {"common": 0, "uncommon": 0, "rare": 15, "epic": 50, "gold": 35}),
    ("map7", "Elísios", "hp_pot_m", "cosmo_pot_m", 0.28, 0.22, 0.28,
     {"common": 14, "uncommon": 28, "rare": 32, "epic": 18, "gold": 8},
     {"common": 0, "uncommon": 0, "rare": 28, "epic": 48, "gold": 24},
     {"common": 0, "uncommon": 0, "rare": 10, "epic": 46, "gold": 44}),
]

tables = {}
for mkey, label, hp_pot, cs_pot, hp_ch, cs_ch, eq_ch, mob_w, mb_w, boss_w in MAP_DROP_PROFILES:
    hp_name = "Poção Vital P" if hp_pot == "hp_pot_s" else "Poção Vital M"
    cs_name = "Elixir de Cosmo P" if cs_pot == "cosmo_pot_s" else "Elixir de Cosmo M"
    tables[f"mob_{mkey}"] = [
        {"kind": "consumable", "itemId": hp_pot, "name": hp_name, "chance": hp_ch, "minQty": 1, "maxQty": 1, "rarity": "uncommon"},
        {"kind": "consumable", "itemId": cs_pot, "name": cs_name, "chance": cs_ch, "minQty": 1, "maxQty": 1, "rarity": "uncommon"},
    ]
    tables[f"miniboss_{mkey}"] = [
        {"kind": "consumable", "itemId": hp_pot, "name": hp_name, "chance": 0.65, "minQty": 1, "maxQty": 2, "rarity": "uncommon"},
        {"kind": "consumable", "itemId": cs_pot, "name": cs_name, "chance": 0.50, "minQty": 1, "maxQty": 2, "rarity": "uncommon"},
    ]
    tables[f"boss_{mkey}"] = [
        {"kind": "consumable", "itemId": "hp_pot_m", "name": "Poção Vital M", "chance": 0.85, "minQty": 2, "maxQty": 3, "rarity": "uncommon"},
        {"kind": "consumable", "itemId": "cosmo_pot_m", "name": "Elixir de Cosmo M", "chance": 0.70, "minQty": 1, "maxQty": 2, "rarity": "uncommon"},
    ]

# Aliases legados para compatibilidade com scripts/testes anteriores
tables["mob_easy"] = tables["mob_map1"]
tables["boss_easy"] = tables["boss_map2"]
tables["mob_medium"] = tables["mob_map5"]
tables["boss_medium"] = tables["boss_map5"]
tables["mob_hard"] = tables["mob_map6"]
tables["boss_hard"] = tables["boss_map6"]
tables["mob_extreme"] = tables["mob_map7"]
tables["boss_extreme"] = tables["boss_map7"]

drops_doc = {
    "version": "2.0.0",
    "sellPriceFormula": {
        "rarityBase": {
            "common": 22,
            "uncommon": 45,
            "rare": 95,
            "epic": 230,
            "gold": 560,
        },
        "levelScalePerLevel": 0.045,
    },
    "craftMaterialDrops": {
        "enabled": True,
        "tierChances": {
            "1": 0.145,
            "2": 0.10,
            "3": 0.065,
            "4": 0.032,
            "5": 0.0052,
        },
        "miniBossMultiplier": 3.0,
        "bossGuaranteed": {
            "enabled": True,
            "tier4Weight": 65,
            "tier5Weight": 35,
        },
    },
    "tables": tables,
}

with open(OUT_DIR / "drops.json", "w", encoding="utf-8") as f:
    json.dump(drops_doc, f, indent=2, ensure_ascii=False)

print(
    f"Generated v2.0.0: {len(monsters_list)} monsters across {len(PACING['mapBands'])} maps, "
    f"{sum(len(m['zones']) for m in zones_doc['maps'].values())} hunting zones, "
    f"{len(tables)} drop tables."
)
