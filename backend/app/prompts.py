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
