"""Extrait les statistiques des équipes de l'AHM Varennes depuis l'API publique Spordle
et génère les fichiers de données du tableau de bord :

- data/teams.js : liste des équipes (la première est l'équipe affichée par défaut) ;
- data/teams/<slug>.js : données anonymisées d'une équipe.

Les feuilles de match et alignements des matchs terminés sont gardés dans .cache/spordle/
(non versionné ; conservé entre les exécutions par le cache GitHub Actions) : seuls les nouveaux
matchs sont demandés à l'API. La fiche de chaque équipe (nom, catégorie, logo, organisation) y est
aussi gardée ; supprimer .cache/spordle/team-<id>.json pour la rafraîchir.

Usage : SPORDLE_API_KEY=... python3 scripts/build_data.py
"""
import json, os, re, unicodedata, urllib.parse, subprocess, datetime, zoneinfo, pathlib

API = "https://pub-api.play.spordle.com/api/sp"
HEADERS = {
    "authorization": f"API-Key {os.environ['SPORDLE_API_KEY']}",
    "origin": "https://www.ahmv.net",
    "referer": "https://www.ahmv.net/",
    "x-page-type": "ASSOCIATION",
    "accept-language": "fr",
    "user-agent": "Mozilla/5.0",
}
# Spordle team ids (number in https://www.ahmv.net/fr/teams/<id>). The first one is the default team.
TEAMS = [
    212042,  # M13 A – Blitz 2 Varennes
    182223,  # M11 B – Blitz 1 Varennes
    181419,  # M13 AA – Grand Ducs 1 Richelieu (Regroupement Grands-Ducs Richelieu)
]
# Spordle office names are short or in capitals; use a readable name for the known ones.
ASSOCIATION_NAMES = {6177: "Association de hockey mineur de Varennes"}
SMALL_WORDS = {"de", "du", "des", "la", "le", "les", "et", "en", "d", "l"}


def association_name(office):
    if office.get("id") in ASSOCIATION_NAMES:
        return ASSOCIATION_NAMES[office["id"]]
    name = fr(office) or ""
    if name.isupper():
        words = re.split(r"(\s+|-)", name.lower())
        name = "".join(w if (i and w in SMALL_WORDS) else w[:1].upper() + w[1:] for i, w in enumerate(words))
    return name
TZ = zoneinfo.ZoneInfo("America/Toronto")
ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
# Raw Spordle responses (full names): never commit or publish this directory.
CACHE_DIR = ROOT / ".cache" / "spordle"
api_calls = 0


def get(path, flt=None):
    global api_calls
    api_calls += 1
    url = f"{API}/{path}"
    if flt is not None:
        url += ("&" if "?" in url else "?") + "filter=" + urllib.parse.quote(json.dumps(flt))
    cmd = ["curl", "-sSf", "--max-time", "30"]
    for k, v in HEADERS.items():
        cmd += ["-H", f"{k}: {v}"]
    return json.loads(subprocess.run(cmd + [url], check=True, capture_output=True).stdout)


def game_details(game_id, team_id, goals_for, goals_against):
    """Box score and lineups of a finished game, from the cache when available.

    Only complete sheets are cached (goal events match the final score and a lineup exists), so a
    sheet still being entered right after the game is fetched again on the next run.
    """
    path = CACHE_DIR / f"{game_id}.json"
    if path.exists():
        cached = json.loads(path.read_text(encoding="utf-8"))
        return cached["boxScore"], cached["lineups"]
    box = get(f"games/{game_id}/boxScore")
    lineups = get(f"games/{game_id}/lineups")
    goals = box.get("goals", [])
    ours = sum(1 for e in goals if e["teamId"] == team_id)
    complete = ours == goals_for and len(goals) - ours == goals_against and lineups.get(str(team_id))
    if complete:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"boxScore": box, "lineups": lineups}, ensure_ascii=False), encoding="utf-8")
    return box, lineups


def team_info(team_id):
    """Team identity (name, category, season, logo, organisation): fetched once, then read from the cache."""
    path = CACHE_DIR / f"team-{team_id}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    team = get(f"teams/{team_id}", {"include": ["category", "office"]})
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(team, ensure_ascii=False), encoding="utf-8")
    return team


def fr(obj, key="name"):
    return ((obj or {}).get("i18n") or {}).get("fr", {}).get(key) or (obj or {}).get(key)


PERIOD_ORDER = {"1": 1, "2": 2, "3": 3, "OT": 4, "SO": 5}


def event_order(e):
    gt = e.get("gameTime") or {}
    if gt.get("elapsedMinutes") is not None:
        t = gt["elapsedMinutes"] * 60 + (gt.get("elapsedSeconds") or 0)
    else:
        t = -((gt.get("minutes") or 0) * 60 + (gt.get("seconds") or 0))
    return (PERIOD_ORDER.get(str(gt.get("period")), 9), t)


# Out-of-province game sheets (e.g. tournaments in Ontario) come without French labels.
INFRACTION_FR = {
    "Tripping": "Faire trébucher", "Interference": "Obstruction", "Body-Checking": "Mise en échec corporelle",
    "Body Checking": "Mise en échec corporelle", "Slashing": "Coup de bâton", "Head Contact": "Contact à la tête",
    "Hooking": "Accrocher", "Holding": "Retenir", "Roughing": "Rudesse", "Cross-Checking": "Donner un double échec",
    "Cross Checking": "Donner un double échec", "Checking from Behind": "Mise en échec par derrière",
    "High-Sticking": "Bâton élevé", "High Sticking": "Bâton élevé", "Too Many Players": "Trop de joueurs sur la glace",
    "Unsportsmanlike Conduct": "Conduite antisportive", "Delay of Game": "Retarder le match", "Elbowing": "Coup de coude",
    "Kneeing": "Coup de genou", "Boarding": "Mise en échec contre la bande", "Charging": "Charger", "Spearing": "Darder",
    "Butt-Ending": "Six pouces", "Holding the Stick": "Retenir le bâton", "Fighting": "Bagarre",
}
DURATION_FR = {"Minor": "Mineure", "Major": "Majeure", "Double Minor": "Double mineure", "Misconduct": "Inconduite",
               "Game Misconduct": "Inconduite de partie"}

TYPE_FR = {"League": "Saison", "Tournament": "Tournoi", "Exhibition": "Hors-concours", "Playoffs": "Séries"}

def short_name(full, first=None, last=None, letters=1):
    """'JEAN TREMBLAY' -> 'JEAN T.' (first name + last-name initial)."""
    if not (first and last):
        parts = (full or "").split()
        if len(parts) < 2:
            return full
        first, last = parts[0], " ".join(parts[1:])
    return f"{first.strip()} {last.strip()[:letters]}."


def anonymize(d):
    """The site is public and players are minors: publish only 'First L.' and opaque ids.

    Spordle participant ids are replaced because they map to public profile pages
    that would reveal full names.
    """
    aliases = {}

    def alias(pid):
        if pid is None:
            return None
        return aliases.setdefault(pid, len(aliases) + 1)

    people = d["roster"] + d["coaches"]
    by_full = {}
    for person in people:
        letters = 1
        name = short_name(person["name"], person.get("firstName"), person.get("lastName"), letters)
        # Disambiguate players who would share the same short name.
        while name in by_full.values() and letters < len(person.get("lastName") or ""):
            letters += 1
            name = short_name(person["name"], person.get("firstName"), person.get("lastName"), letters)
        by_full[person["name"]] = name
        person["name"] = name
        person.pop("firstName", None)
        person.pop("lastName", None)
    for r in d["roster"]:
        r["id"] = alias(r["id"])

    def rename(full):
        return by_full.get(full) or short_name(full)

    for g in d["games"]:
        if "lineup" in g:
            g["lineup"] = [alias(pid) for pid in g["lineup"]]
            g["goalieId"] = alias(g["goalieId"])
        for x in g.get("goals", []):
            x["scorer"] = rename(x["scorer"])
            x["scorerId"] = alias(x["scorerId"])
            for a in x["assists"]:
                a["name"] = rename(a["name"])
                a["id"] = alias(a["id"])
        for x in g.get("penalties", []):
            x["player"] = rename(x["player"]) if x["player"] else None
            x["playerId"] = alias(x["playerId"])


def build_team(team_id):
    team = team_info(team_id)
    schedules = get(f"teams/{team_id}/schedules", {"include": ["office"]})
    games = get("games", {
        "order": ["startTime ASC"],
        "where": {"or": [{"awayTeamId": team_id}, {"homeTeamId": team_id}]},
        "include": ["teamStats", "surface", "awayTeam", "homeTeam"],
    })

    out_games = []
    roster = {}
    coaches = {}

    EXCLUDED_TYPES = {"Exhibition"}
    schedules = [s for s in schedules if s.get("type") not in EXCLUDED_TYPES]
    sched_by_id = {s["id"]: s for s in schedules}
    games = [g for g in games if g["scheduleId"] in sched_by_id]

    for g in games:
        start = datetime.datetime.fromisoformat(g["startTime"].replace("Z", "+00:00")).astimezone(TZ)
        home = g["homeTeamId"] == team_id
        opp = g["awayTeam"] if home else g["homeTeam"]
        sched = sched_by_id.get(g["scheduleId"], {})
        surface = g.get("surface") or {}
        venue = surface.get("venue") or {}
        ts = {t["teamId"]: t for t in (g.get("teamStats") or [])}
        us, them = ts.get(team_id), ts.get(opp["id"])
        played = bool(us and us.get("goalFor") is not None and them)
        entry = {
            "id": g["id"],
            "number": g.get("number"),
            "date": start.strftime("%Y-%m-%d"),
            "time": start.strftime("%H:%M"),
            "home": home,
            "opponent": opp["name"],
            "opponentLogo": opp.get("logoUrl"),
            "scheduleId": g["scheduleId"],
            "scheduleName": sched.get("name"),
            "scheduleType": TYPE_FR.get(sched.get("type"), sched.get("type")),
            "venue": f"{venue.get('name', '')} ({surface.get('name', '')}) – {venue.get('city', '')}".strip(" –()"),
            "status": g.get("status"),
            "played": played,
        }
        if played:
            entry.update({
                "goalsFor": us["goalFor"],
                "goalsAgainst": them["goalFor"],
                "result": {"win": "V", "loss": "D", "tie": "N"}.get(us.get("gameResult"), us.get("gameResult")),
                "winLossType": us.get("winLossType"),
                "pim": us.get("pim"),
                "ppg": us.get("ppg"), "ppo": us.get("ppo"),
                "oppPpg": them.get("ppg"), "oppPpo": them.get("ppo"),
            })
            box, lineups = game_details(g["id"], team_id, us["goalFor"], them["goalFor"])
            lineup = lineups.get(str(team_id), [])
            goals = []
            for ev in sorted(box.get("goals", []), key=event_order):
                gt = ev["gameTime"]
                goals.append({
                    "period": str(gt.get("period")),
                    "time": f"{gt.get('minutes') or 0:02d}:{gt.get('seconds') or 0:02d}",
                    "ours": ev["teamId"] == team_id,
                    "scorer": (ev.get("participant") or {}).get("fullName"),
                    "scorerId": (ev.get("participant") or {}).get("participantId"),
                    "number": (ev.get("participant") or {}).get("number"),
                    "assists": [{"name": a["fullName"], "id": a["participantId"], "number": a.get("number")} for a in ev.get("assists", [])],
                    "pp": ev.get("isPowerplay"), "sh": ev.get("isShorthanded"), "en": ev.get("isEmptyNet"),
                })
            pens = []
            for ev in sorted(box.get("penalties", []), key=event_order):
                gt = ev["gameTime"]
                pens.append({
                    "period": str(gt.get("period")),
                    "time": f"{gt.get('minutes') or 0:02d}:{gt.get('seconds') or 0:02d}",
                    "ours": ev["teamId"] == team_id,
                    "player": (ev.get("participant") or {}).get("fullName"),
                    "playerId": (ev.get("participant") or {}).get("participantId"),
                    "infraction": ((ev.get("i18n") or {}).get("fr") or {}).get("infraction")
                    or INFRACTION_FR.get(ev.get("infraction"), ev.get("infraction")),
                    "duration": DURATION_FR.get(fr(ev.get("duration")), fr(ev.get("duration"))),
                })
            entry["goals"] = goals
            entry["penalties"] = pens
            goalies_in_game = []
            dressed = []
            for m in lineup:
                pos = m.get("positions") or []
                p = m.get("participant") or {}
                if m.get("number") is None and not any(x in ("C", "D", "F", "G") for x in pos):
                    coaches[p.get("id")] = {"name": p.get("fullName"), "firstName": p.get("firstName"), "lastName": p.get("lastName"), "role": pos[0] if pos else ""}
                    continue
                pid = p.get("id")
                r = roster.setdefault(pid, {"id": pid, "name": p.get("fullName"), "firstName": p.get("firstName"), "lastName": p.get("lastName"), "number": m.get("number"), "positions": pos, "affiliate": m.get("isAffiliate"), "captain": False, "alternate": False})
                r["captain"] |= bool(m.get("isCaptain"))
                r["alternate"] |= bool(m.get("isAlternate"))
                dressed.append(pid)
                if "G" in pos:
                    goalies_in_game.append((m.get("isStarter"), pid))
            goalies_in_game.sort(reverse=True)
            entry["lineup"] = dressed
            entry["goalieId"] = goalies_in_game[0][1] if goalies_in_game else None
        out_games.append(entry)

    # Player and goalie stats are computed client-side (app.js) so they can be filtered by game type.
    roster_out = sorted(roster.values(), key=lambda r: (r["number"] is None, r["number"] or 0))

    # Standings for league schedules
    standings = []
    for s in schedules:
        if s.get("type") != "League":
            continue
        rows = get(f"schedules/{s['id']}/teamStats", {"where": {"team": {"name": {"neq": "TBA"}}}, "include": ["team", "group"]})
        names = {}
        for gm in games:
            names[gm["homeTeam"]["id"]] = gm["homeTeam"]["name"]
            names[gm["awayTeam"]["id"]] = gm["awayTeam"]["name"]
        table = []
        for t in sorted(rows, key=lambda t: t.get("ranking") or 99):
            table.append({
                "rank": t.get("ranking"), "teamId": t["teamId"],
                "team": (t.get("team") or {}).get("name") or names.get(t["teamId"], f"Équipe {t['teamId']}"),
                "logo": (t.get("team") or {}).get("logoUrl"),
                "gp": t.get("gamesPlayed"), "w": t.get("wins"), "l": t.get("losses"), "t": t.get("ties"),
                "pts": t.get("points"), "gf": t.get("goalFor"), "ga": t.get("goalAgainst"), "diff": t.get("diff"),
                "pim": t.get("pim"), "ppPct": t.get("powerplayPct"), "pkPct": t.get("penaltyKillPct"),
                "ppFraction": t.get("powerplayFraction"), "pkFraction": t.get("penaltyKillFraction"),
                "sportsmanship": t.get("sportsmanship"), "pointsPct": t.get("pointsPct"),
            })
        standings.append({"scheduleId": s["id"], "name": s["name"], "league": fr(s.get("office")), "rows": table})

    data = {
        "generatedAt": datetime.datetime.now(TZ).isoformat(timespec="minutes"),
        "source": f"https://www.ahmv.net/fr/teams/{team_id}",
        "team": {
            "id": team_id, "name": team["name"], "shortName": team["shortName"],
            "category": fr(team["category"]), "season": team["seasonId"], "logo": team.get("logoUrl"),
            "homeColor": team.get("homeColor"), "awayColor": team.get("awayColor"),
            "association": association_name(team.get("office") or {}),
        },
        "coaches": sorted(coaches.values(), key=lambda c: (c["role"] != "Head Coach", c["name"])),
        "schedules": [{"id": s["id"], "name": s["name"], "type": TYPE_FR.get(s["type"], s["type"]), "league": fr(s.get("office"))} for s in schedules],
        "games": out_games,
        "roster": roster_out,
        "standings": standings,
    }
    anonymize(data)
    return data


def slugify(text):
    text = unicodedata.normalize("NFD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def write_js(path, var, value, comment=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        if comment:
            f.write(f"// {comment}\n")
        f.write(f"window.{var} = ")
        json.dump(value, f, ensure_ascii=False, indent=1)
        f.write(";\n")


index = []
for team_id in TEAMS:
    data = build_team(team_id)
    team = data["team"]
    # Short names are inconsistent ("BLITZ 2" vs "BLITZ 1 VARENNES"): drop the city for a stable slug.
    slug = re.sub(r"-varennes$", "", slugify(f"{team['category']} {team['shortName']}"))
    write_js(DATA_DIR / "teams" / f"{slug}.js", "TEAM_DATA", data,
             f"Données statiques extraites de Spordle (Hockey Québec). Générées le {data['generatedAt']}")
    index.append({"slug": slug, "id": team_id, "category": team["category"], "name": team["name"]})
    games = data["games"]
    print(slug, "games", len(games), "played", sum(g["played"] for g in games), "roster", len(data["roster"]),
          "standings", [len(s["rows"]) for s in data["standings"]])

write_js(DATA_DIR / "teams.js", "TEAMS", index, "Équipes disponibles ; la première est affichée par défaut.")
print("appels à l'API Spordle :", api_calls)
