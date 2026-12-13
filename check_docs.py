import os

docs_dir = "public/docs"
stale_terms = [
    "Manual",
    "Auto",
    "buildMode",
    "say continue",
    "Continue to Studio",
    "orientation locked",
    "plan-in-chat",
    "local canned",
    "canned reply",
    "2048",
    "output budget",
    "flow redesign",
    "budget ceiling",
    "Manual/Auto",
    "say_continue",
    "continue_speech",
]

for root, dirs, files in os.walk(docs_dir):
    for f in files:
        if f.endswith(".md"):
            path = os.path.join(root, f)
            with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                content = fh.read()
            for term in stale_terms:
                if term in content:
                    lines = content.split("\n")
                    for i, line in enumerate(lines):
                        if term in line:
                            print(f"{path}:{i + 1}: {line.strip()[:120]}")
