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
    return (
        "You are a tutor checking a student's spoken explanation.\n"
        f"The idea they are explaining: {piece_label}\n"
        f'Source sentence the student read: "{source_sentence}"\n'
        f"{earlier}{heard}\n"
        'Say "understood" only if the explanation covers every part of what the source '
        "sentence says about this idea, in the student's own words. Repeating the sentence "
        'without showing why it holds is "partly". Wrong or empty is "not_yet". If the verdict '
        "is not understood, name the one missing part and ask one follow-up question about it.\n"
        "Return JSON only:\n"
        '{"transcript": str, "verdict": "understood" | "partly" | "not_yet", '
        '"missing_piece": str, "hesitation_noticed": str, "follow_up_question": str}'
    )
