path = "src/shell/StudioEditor.tsx"
with open(path, "rb") as f:
    content = f.read()

# Remove resolveInitialStudioMode from the import, keep resolveOpenStudioMode
old_import = b"import { StudioModeSwitch, writeStoredStudioMode, resolveInitialStudioMode, type StudioMode } from './StudioModeSwitch';"
new_import = b"import { StudioModeSwitch, writeStoredStudioMode, resolveOpenStudioMode, type StudioMode } from './StudioModeSwitch';"

content = content.replace(old_import, new_import)

with open(path, "wb") as f:
    f.write(content)
print("DONE")
