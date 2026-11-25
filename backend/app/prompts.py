def split_prompt(term: str, context: str, question: str) -> str:
    return (
        "A first-year student is confused by a term while studying.\n"
        f"Their learning question: {question}\n"
        f"Confusing term: {term}\n"
        f"Surrounding text: {context}\n\n"
        "Split the term into 3 to 5 understanding pieces. Each piece is one sub-idea "
        "the student must grasp to understand the term. Give each piece a short label "
        "(at most 40 characters) and a question a tutor can later ask to check that "
        "sub-idea. Use plain English.\n"
        'Reply as JSON: {"pieces": [{"label": "...", "question": "..."}]}'
    )


def resolve_prompt(pairs: list[tuple[str, str, str, str, str]]) -> str:
    lines = "\n".join(
        f'- pieceId "{pid}" (idea: {label}; question: {question}) vs sentenceId "{sid}": {text}'
        for pid, label, question, sid, text in pairs
    )
    return (
        "A student is reading a web page. For each pair below, decide if the sentence "
        "actually explains the idea, so that reading it would help the student answer the "
        "question. Sharing words is not enough. Answer yes only if the sentence explains "
        "the idea itself.\n"
        f"{lines}\n\n"
        'Reply as JSON: {"judgments": [{"pieceId": "...", "sentenceId": "...", '
        '"yes": true, "why": "one short plain sentence"}]}. Include every pair.'
    )


def tutor_prompt(
    piece_label: str,
    source_sentence: str,
    transcript: str | None = None,
    previous_answers: list[str] | None = None,
    follow_up_question: str = "",
    related: list[tuple[str, str]] | None = None,
    question: str = "",
) -> str:
    earlier = "".join(f'Earlier answer {i}: "{a}"\n' for i, a in enumerate(previous_answers or [], 1))
    if follow_up_question:
        earlier += f'The tutor then asked: "{follow_up_question}"\n'
    if earlier:
        earlier += "Grade the student's combined understanding across all answers.\n"
    heard = (
        f'The student\'s explanation, as typed or transcribed: "{transcript}"'
        if transcript
        else "Listen to the student's audio."
    )
    if related:
        linked = "".join(f'Related sentence about {label}: "{text}"\n' for label, text in related)
        asked = f'The question asked: "{question}"\n' if question else ""
        rule = (
            'Say "understood" only if the answer correctly connects facts from at least two of '
            "these sentences (this idea's sentence and a related one), in the student's own words. "
            "Do not expect anything the sentences do not say. Rewording one sentence alone is "
            '"partly". Wrong or empty is "not_yet". If the verdict is not understood, name the one '
            "missing link and ask one follow-up question about it.\n"
        )
    else:
        linked = asked = ""
        rule = (
            'Say "understood" only if the explanation covers every part of what the source '
            "sentence says about this idea, in the student's own words. Repeating the sentence "
            'without showing why it holds is "partly". Wrong or empty is "not_yet". If the verdict '
            "is not understood, name the one missing part and ask one follow-up question about it.\n"
        )
    return (
        "You are a tutor checking a student's spoken explanation.\n"
        f"The idea they are explaining: {piece_label}\n"
        f'Source sentence the student read: "{source_sentence}"\n'
        f"{linked}{asked}{earlier}{heard}\n"
        f"{rule}"
        "If the student states a wrong idea (not just a gap), set misconception to one short plain "
        'sentence naming it against the right idea, for example: "You said temperature, but the '
        "compressor's main job is raising pressure.\" The verdict then cannot be understood, and "
        "follow_up_question must be a different question that rechecks the right idea, not the "
        "earlier question again. Otherwise misconception is an empty string.\n"
        "Set highlights to at most 6 phrases of 2 to 8 words copied exactly from the transcript: "
        'kind "right" for correct cause-and-effect phrases, kind "wrong" for the misconception phrase.\n'
        "Return JSON only:\n"
        '{"transcript": str, "verdict": "understood" | "partly" | "not_yet", '
        '"missing_piece": str, "hesitation_noticed": str, "follow_up_question": str, '
        '"misconception": str, "highlights": [{"text": str, "kind": "right" | "wrong"}]}'
    )


def explainer_prompt(piece_label: str, source_sentence: str, missing_piece: str = "") -> str:
    missing = f"The student still missed this part: {missing_piece}\n" if missing_piece else ""
    return (
        "You write a short 3D revision explainer for a first-year student.\n"
        f"The idea: {piece_label}\n"
        f'Source sentence: "{source_sentence}"\n'
        f"{missing}"
        "Invent one simple physical metaphor for the idea (for example, chain links for a hash "
        "chain) and show it as a scene script of 3 to 5 steps. Each step has a caption of at most "
        "90 characters in plain English, new actors that appear, and moves of existing actors.\n"
        "Rules: at most 8 actors in total across all steps, each with a unique id. Shapes: "
        '"box", "sphere", "chain_link", "arrow". Colours: "red", "amber", "green", "blue". '
        "Every position is [x, y, z] with each number between -5 and 5. A move is "
        '{"actorId", "to": [x, y, z], "ms": at most 1500} and may only use an actor id that '
        "appeared in this or an earlier step. Make the last step show the answer to what the "
        "source sentence says.\n"
        "Return JSON only:\n"
        '{"title": str, "steps": [{"caption": str, "actors": [{"id": str, "shape": str, '
        '"color": str, "position": [x, y, z]}], "moves": [{"actorId": str, "to": [x, y, z], '
        '"ms": int}]}]}'
    )


def til_prompt(req) -> str:
    items = "\n".join(
        f'- sourceId "{p.sourceId}" | idea: {p.label} | source sentence: "{p.sourceText}" | '
        f'student said: "{p.transcript}"'
        for p in req.greenPieces
    )
    goals = "\n".join(f'- goalId "{g.id}": {g.text}' for g in req.goals)
    goal_rule = (
        f"The student's assignment goals:\n{goals}\n"
        'Give each line a "goalId" of the goal it helps meet, exactly as given, or "" if none fits.\n'
        if goals
        else ""
    )
    return (
        "You write a Today I Learnt card for a first-year student.\n"
        f"Their question: {req.question}\n"
        f"Ideas they explained out loud, each with the source sentence they read:\n{items}\n"
        "Write one line per idea, at most 5 lines, each at most 120 characters, in the student's "
        "own voice (\"I learnt that...\"). Base each line on what the student said and keep it "
        "true to the source sentence. Do not add facts that are not in the source sentence. "
        "Each line must carry the sourceId of the idea it comes from, exactly as given.\n"
        f"{goal_rule}"
        "Return JSON only:\n"
        '{"lines": [{"text": str, "sourceId": str, "goalId": str}]}'
    )


def goals_prompt(brief: str) -> str:
    return (
        "You read a university assignment brief and turn it into exactly 3 short goals the "
        "student must meet.\n"
        f'Assignment brief: "{brief}"\n'
        "Each goal is one plain-English line of at most 90 characters, starting with a verb "
        "(for example, \"Explain how a hash links two blocks\"). Cover the whole brief and do "
        "not add requirements that are not in it.\n"
        "Return JSON only:\n"
        '{"goals": [{"text": str}, {"text": str}, {"text": str}]}'
    )


def connect_question_prompt(piece_label: str, source_sentence: str, related: list[tuple[str, str]]) -> str:
    linked = "".join(f'- {label}: "{text}"\n' for label, text in related)
    return (
        "A student is reading a research paper. Write one question that checks they understand "
        f"how {piece_label} works with the parts around it.\n"
        f'Sentence about {piece_label}: "{source_sentence}"\n'
        f"Sentences about related parts:\n{linked}"
        "The question must need facts from this idea's sentence and at least one related sentence "
        "to answer. It must be answerable from these sentences alone, with no outside knowledge. "
        "Plain English, at most 200 characters.\n"
        'Reply as JSON: {"question": "..."}'
    )
