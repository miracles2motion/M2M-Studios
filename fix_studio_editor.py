path = "src/shell/StudioEditor.tsx"
with open(path, "rb") as f:
    content = f.read()

# Replace 1: remove 'const built' line
content = content.replace(
    b"const built = proj.doc.beats.reduce((n, b) => n + (b.layers.length ? 1 : 0), 0);\r\n",
    b"",
)

# Replace 2: replace resolveInitialStudioMode line
content = content.replace(
    b" const initial = resolveInitialStudioMode(proj.studioMode, built);\r\n",
    b" const initial = resolveOpenStudioMode(proj);\r\n",
)

# Replace 3: remove the comment block and planStatus line, replace setStudioMode
old_comment_block = (
    b" // Phase 2 build lock + Phase 3 stale-build rule: a locked build,\r\n"
    b" // or a persisted 'build' over a paused plan (never resume\r\n"
    b" // silently), falls back to Plan.\r\n"
    b" const planStatus = proj.implementationPlan?.status;\r\n"
    b" setStudioMode(initial === 'build' && (!canEnterBuild(proj.implementationPlan ?? null) || planStatus === 'paused') ? 'plan' : initial);"
)

new_simple = (
    b" // Phase 2 build lock: Build opens only for a real plan (canEnterBuild).\r\n"
    b" setStudioMode(initial === 'build' && !canEnterBuild(proj.implementationPlan ?? null) ? 'plan' : initial);"
)

content = content.replace(old_comment_block, new_simple)

with open(path, "wb") as f:
    f.write(content)
print("DONE")
