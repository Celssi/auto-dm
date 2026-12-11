"""Kept items: a found item with no immediate stat change stays on the character."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from backend.games.brambletrek.characters.entity import (
    BrambletrekCharacter,
    character_from_dict,
    character_to_dict,
)
from backend.games.brambletrek.dm.curated import (
    apply_item_effects,
    item_effect_preview,
    item_should_be_kept,
    kept_item_entry,
    lookup_item,
)

EVENT_CARD = "7 of hearts"  # Journey event that carries the item tag
KEEP_ITEM_CARD = "4 of hearts"  # Item table: note only, no stat change
STAT_ITEM_CARD = "7 of hearts"  # Item table: Health +1, Morale +1


def _setup(isolated_saves, char_id: str = "keeper"):
    from backend.storage import create_session, save_character

    save_character(
        char_id,
        {
            "id": char_id,
            "game_id": "brambletrek",
            "name": "Keeper",
            "legacy": "seer",
            "health": 10,
            "morale": 10,
            "supplies": 10,
        },
    )
    return create_session(character_id=char_id, adventure_id="")


def _draw_item(sid: str, item_card: str) -> None:
    """Apply a pending journey event and let its item draw hand back item_card."""
    from backend.games.brambletrek import play_handlers

    extras = {
        play_handlers.PENDING_JOURNEY_KEY: {
            "cards": [EVENT_CARD],
            "applied": [True],
            "journey_table": "aldwund_surface",
            "depths_trace": [False],
        }
    }
    play_handlers._set_extras(sid, extras)
    draw = {"ok": True, "cards": [item_card], "remaining": 47}
    with patch.object(play_handlers, "draw_cards", return_value=draw):
        play_handlers.draw_journey_item(sid, "keeper", 0)


def _kept_item(sid: str, item_card: str) -> None:
    """Draw an item, then start a fresh journey day so the next draw is not blocked."""
    from backend.games.brambletrek import play_handlers
    from backend.storage import get_session, update_session_extras

    _draw_item(sid, item_card)
    extras = get_session(sid)["extras"]
    extras.pop(play_handlers.PENDING_JOURNEY_KEY, None)
    update_session_extras(sid, extras)


def test_stat_item_is_not_kept(isolated_saves):
    from backend.storage import get_character

    sid = _setup(isolated_saves)
    _draw_item(sid, STAT_ITEM_CARD)

    char = get_character("keeper")
    assert (char["health"], char["morale"]) == (11, 11)
    assert char["kept_items"] == []


def test_note_only_item_is_kept_with_card_label_zone_and_note(isolated_saves):
    from backend.storage import get_character

    sid = _setup(isolated_saves)
    _draw_item(sid, KEEP_ITEM_CARD)

    char = get_character("keeper")
    assert (char["health"], char["morale"], char["supplies"]) == (10, 10, 10)
    assert char["kept_items"] == [
        {
            "card": KEEP_ITEM_CARD,
            "label": "Cloak of the Wandering Leaf",
            "zone": "surface",
            "note": "Skip next encounter",
        }
    ]


def test_same_card_is_kept_only_once(isolated_saves):
    from backend.storage import get_character

    sid = _setup(isolated_saves)
    _kept_item(sid, KEEP_ITEM_CARD)
    _draw_item(sid, KEEP_ITEM_CARD)

    assert [row["card"] for row in get_character("keeper")["kept_items"]] == [KEEP_ITEM_CARD]


def test_kept_items_survive_finish_day(isolated_saves):
    from backend.games.brambletrek import play_handlers
    from backend.storage import get_character

    sid = _setup(isolated_saves)
    _draw_item(sid, KEEP_ITEM_CARD)
    # Finish the day with no open events; kept items are part of the character, not the day.
    play_handlers._set_extras(
        sid, {play_handlers.PENDING_JOURNEY_KEY: {"cards": [], "applied": []}}
    )
    out = play_handlers.finish_journey_day(sid, "keeper")

    assert len(out["character"]["kept_items"]) == 1
    assert len(get_character("keeper")["kept_items"]) == 1


def test_mark_item_spent_removes_the_row_and_touches_no_stats(isolated_saves):
    from backend.games.brambletrek import play_handlers
    from backend.storage import get_character

    sid = _setup(isolated_saves)
    _draw_item(sid, KEEP_ITEM_CARD)
    before = get_character("keeper")

    out = play_handlers.mark_item_spent(sid, "keeper", KEEP_ITEM_CARD)

    assert out["character"]["kept_items"] == []
    char = get_character("keeper")
    assert (char["health"], char["morale"], char["supplies"]) == (
        before["health"],
        before["morale"],
        before["supplies"],
    )
    assert out["header"]["health"] == char["health"]


def test_mark_item_spent_without_the_card_is_a_no_op(isolated_saves):
    from backend.games.brambletrek import play_handlers
    from backend.storage import get_character

    sid = _setup(isolated_saves)
    _draw_item(sid, KEEP_ITEM_CARD)

    out = play_handlers.mark_item_spent(sid, "keeper", "9 of clubs")
    assert len(out["character"]["kept_items"]) == 1
    assert len(get_character("keeper")["kept_items"]) == 1
    with pytest.raises(ValueError):
        play_handlers.mark_item_spent(sid, "keeper", "   ")


def test_character_round_trip_keeps_rows_and_drops_junk():
    char = BrambletrekCharacter(
        id="round",
        kept_items=[
            {"card": KEEP_ITEM_CARD, "label": "Cloak", "zone": "surface", "note": "Skip"},
        ],
    )
    reloaded = character_from_dict(character_to_dict(char))
    assert reloaded.kept_items == char.kept_items

    # A save written before this feature loads as an empty list.
    assert character_from_dict({"id": "legacy"}).kept_items == []
    # Rows that are not dicts, or without a card, are skipped.
    junk = character_from_dict({"id": "junk", "kept_items": ["cloak", None, {"card": ""}]})
    assert junk.kept_items == []


def test_kept_item_route_reports_missing_session_and_card(isolated_saves):
    from fastapi import HTTPException

    from backend.routes.brambletrek import MarkItemSpentBody, journey_mark_item_spent

    sid = _setup(isolated_saves)
    with pytest.raises(HTTPException) as missing_session:
        journey_mark_item_spent("nope", MarkItemSpentBody(card=KEEP_ITEM_CARD))
    assert missing_session.value.status_code == 404

    journey_mark_item_spent(sid, MarkItemSpentBody(card=KEEP_ITEM_CARD))
    with pytest.raises(HTTPException) as no_card:
        journey_mark_item_spent(sid, MarkItemSpentBody(card="  "))
    assert no_card.value.status_code == 400


def test_item_helpers_and_preview_have_no_dashes():
    stat_item = lookup_item(STAT_ITEM_CARD)
    keep_item = lookup_item(KEEP_ITEM_CARD)
    assert item_should_be_kept(stat_item) is False
    assert item_should_be_kept(keep_item) is True

    char = BrambletrekCharacter(id="h")
    assert apply_item_effects(char, stat_item) == "Health 10→11, Morale 10→11"
    assert apply_item_effects(char, keep_item) == "No immediate stat change"
    assert kept_item_entry(keep_item) == {
        "card": KEEP_ITEM_CARD,
        "label": "Cloak of the Wandering Leaf",
        "zone": "surface",
        "note": "Skip next encounter",
    }

    # Note-only items keep their note; the fallback preview is dash free.
    assert item_effect_preview(keep_item) == "Skip next encounter"
    plain = {key: value for key, value in keep_item.items() if key != "note"}
    preview = item_effect_preview(plain)
    assert "—" not in preview and "–" not in preview
    assert preview == "One-time use, keep until spent"