"""Which earlier papers `recall` finds for a new one. Every paper here is invented."""

import recall

SAMPLER = {
    "id": "2612.00001",
    "title": "Step sizes for sampling log-concave targets",
    "abstract": "We sample from strongly log-concave targets with a Langevin step.",
    "date": "2026-12-14",
    "status": "star",
}
STREAM = {
    "id": "2612.00002",
    "title": "An age scale from star clusters",
    "abstract": "A model dates open clusters with lithium.",
    "date": "2026-12-15",
}
OTHER = {"id": "2612.00003", "title": "Vision transformers for medical images"}
MEMORY = recall.Memory([SAMPLER, STREAM, OTHER])


def test_similar_finds_the_paper_on_the_same_question():
    new = {
        "id": "2612.00004",
        "title": "Log-concave posteriors in regression",
        "abstract": "These posteriors are strongly log-concave, which speeds Langevin sampling.",
    }
    found = MEMORY.similar(new)
    assert found[0][1] is SAMPLER
    assert 0 < found[0][0] <= 1


def test_similar_leaves_out_the_paper_itself_and_unrelated_ones():
    assert SAMPLER not in [record for _, record in MEMORY.similar(SAMPLER)]
    assert MEMORY.similar({"id": "x", "title": "Coral reef acoustics"}) == []


def test_identical_text_has_similarity_one():
    score, record = MEMORY.similar({**STREAM, "id": "copy"})[0]
    assert record is STREAM
    assert abs(score - 1) < 1e-9


def test_limit_and_order():
    twins = recall.Memory([{**SAMPLER, "id": str(i)} for i in range(5)])
    assert [record["id"] for _, record in twins.similar({**SAMPLER, "id": "new"}, limit=2)] == ["0", "1"]


def test_plurals_match_and_stop_words_do_not_count():
    assert MEMORY.similar({"title": "which clusters did we use for ages"})[0][1] is STREAM
    assert MEMORY.similar({"title": "the of and"}) == []


def test_empty_memory_and_empty_record():
    assert recall.Memory([]).similar(SAMPLER) == []
    assert MEMORY.similar({"id": "x", "title": ""}) == []


def test_words_drop_tex_commands():
    assert "mathcal" not in recall.words(r"the $\mathcal{N}$ prior")


def test_describe_names_date_and_status():
    line = recall.describe(SAMPLER)
    assert line.startswith("2612.00001 (2026-12-14, star) Step sizes")
    assert "no date" in recall.describe(OTHER)


def test_shared_general_words_alone_are_no_match():
    general = [
        {"id": f"2611.0000{n}", "title": f"A catalog of {topic}", "abstract": f"We present a new method for {topic} and compare it with earlier results on large data."}
        for n, topic in enumerate(["supernova hosts", "open clusters", "radio halos", "lensing arcs"])
    ]
    new = {"id": "x", "title": "Stellar distances", "abstract": "We present a new method for distances and compare it with other results on simulated data."}
    assert recall.Memory(general).similar(new) == []
