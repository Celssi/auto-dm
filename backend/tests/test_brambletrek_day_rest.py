"""End-of-day rest, Recovery Tables and deck persistence (Core Rulebook pp. 8, 15-16)."""

from __future__ import annotations

from backend.games.brambletrek.characters.entity import BrambletrekCharacter
from backend.games.brambletrek.recovery import resolve_zero_resources, rest_at_day_end


def test_rest_spends_four_supplies_for_two_health(isolated_saves):
    char = BrambletrekCharacter(name="R", health=10, morale=10, supplies=9)
    out = rest_at_day_end(char, char_id="r1")
    assert out["rested"] is True
    assert (char.health, char.supplies) == (12, 5)


def test_rest_with_fewer_than_four_supplies_draws_supplies_recovery(isolated_saves):
    char = BrambletrekCharacter(name="R", health=10, morale=10, supplies=3)
    out = rest_at_day_end(char, char_id="r1")
    assert out["rested"] is False
    assert char.health == 10
    assert char.supplies == 10  # half of max 20 (p. 16)
    assert out["recoveries"][0]["stat"] == "supplies"


def test_zero_resource_triggers_recovery(isolated_saves):
    char = BrambletrekCharacter(name="R", health=8, morale=0, supplies=8)
    recs = resolve_zero_resources(char, char_id="r1")
    assert [r["stat"] for r in recs] == ["morale"]
    assert char.morale == 10
    assert recs[0]["label"]


def test_finish_day_rests_reshuffles_and_skips_recovery_day(isolated_saves):
    from backend.games.brambletrek import play_handlers
    from backend.play_tools import deck_remaining, draw_cards
    from backend.storage import create_session, get_character, save_character

    save_character(
        "d1",
        {
            "id": "d1",
            "game_id": "brambletrek",
            "name": "D",
            "legacy": "seer",
            "health": 10,
            "morale": 10,
            "supplies": 4,
            "journey_day": 1,
        },
    )
    sid = create_session(character_id="d1", adventure_id="")
    draw_cards(10, game_id="brambletrek", char_id="d1")
    out = play_handlers.finish_journey_day(sid, "d1")
    char = get_character("d1")
    # 4 Supplies paid for +2 Health; Supplies hit 0 -> Supplies Recovery -> the next day is lost.
    assert char["health"] == 12
    assert char["supplies"] == 10
    assert out["lost_day"] is True
    assert char["journey_day"] == 3
    assert deck_remaining("brambletrek", "d1") == 52  # reshuffled for the new day
    out = play_handlers.finish_journey_day(sid, "d1")
    char = get_character("d1")
    assert out["lost_day"] is False
    assert (char["health"], char["supplies"], char["journey_day"]) == (14, 6, 4)


def test_deck_state_survives_process_cache_loss(isolated_saves):
    from backend.play_tools import clear_deck_store, deck_remaining, draw_cards

    first = draw_cards(5, game_id="brambletrek", char_id="p1")
    assert first["ok"] and first["remaining"] == 47
    clear_deck_store()  # simulate a new Cloud Run instance
    assert deck_remaining("brambletrek", "p1") == 47
    again = draw_cards(1, game_id="brambletrek", char_id="p1")
    assert again["cards"][0] not in first["cards"]


def test_draw_error_key_present():
    from backend.play_tools import draw_cards

    out = draw_cards(0, game_id="brambletrek", char_id="x")
    assert out["ok"] is False and out["error"]


def test_later_gain_clears_recovery_mark():
    from backend.games.brambletrek.recovery import merge_pending_recovery_stats

    char = BrambletrekCharacter(name="R", health=1, morale=0, supplies=8)
    # Stale mid-day health mark is dropped once Health is above 0 again.
    pending = merge_pending_recovery_stats(["health"], char)
    assert pending == ["morale"]
    # Can't-rest Supplies Recovery still forces a mark above 0.
    forced = merge_pending_recovery_stats([], char, forced=["supplies"])
    assert forced == ["morale", "supplies"]


def test_zero_resources_survive_reload():
    from backend.games.brambletrek.characters.entity import character_from_dict, character_to_dict

    char = BrambletrekCharacter(name="R", health=0, morale=0, supplies=0)
    loaded = character_from_dict(character_to_dict(char))
    assert (loaded.health, loaded.morale, loaded.supplies) == (0, 0, 0)


def test_format_recovery_narrative_uses_book_prompt():
    from backend.games.brambletrek.dm.curated import lookup_recovery
    from backend.games.brambletrek.recovery import format_recovery_narrative

    row = lookup_recovery("morale", "J of clubs")
    assert row and row["prompt"] == "You hear an uplifting tune carried by the wind."
    rec = {
        "stat": "morale",
        "card": "J of clubs",
        "label": row["label"],
        "prompt": row["prompt"],
        "before": 0,
        "after": 10,
    }
    story = format_recovery_narrative(rec)
    assert story.startswith("You hear an uplifting tune carried by the wind.")
    assert "Morale returns from 0 to 10" in story


def test_finish_day_recovery_is_added_to_story_and_lonelog(isolated_saves, monkeypatch):
    from backend.games.brambletrek import play_handlers
    from backend.storage import (
        create_session,
        get_character,
        get_session,
        get_session_lonelog,
        save_character,
    )

    save_character(
        "story1",
        {
            "id": "story1",
            "game_id": "brambletrek",
            "name": "Nuuskuli",
            "legacy": "scrapper",
            "health": 16,
            "morale": 10,
            "supplies": 2,
            "journey_day": 4,
        },
    )
    sid = create_session(character_id="story1", adventure_id="")
    monkeypatch.setattr(
        "backend.games.brambletrek.recovery.draw_cards",
        lambda **_kwargs: {"ok": True, "cards": ["J of spades"], "remaining": 51},
    )
    play_handlers.finish_journey_day(sid, "story1")

    char = get_character("story1")
    assert (char["supplies"], char["journey_day"]) == (10, 6)
    session = get_session(sid)
    messages = session["messages"]
    assert messages, "recovery should add a story beat"
    beat = messages[-1]
    assert beat["role"] == "assistant"
    assert "An adventurer provides you with ample provisions." in beat["content"]
    assert "Supplies returns from 2 to 10" in beat["content"]
    lonelog = get_session_lonelog(sid)
    assert f"=> {beat['content']}" in lonelog
    assert "Supplies Recovery" in lonelog
    assert all(m.get("content") for m in messages)
