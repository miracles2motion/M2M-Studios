path = "src/__tests__/creationFlow.test.ts"
with open(path, "r") as f:
    lines = f.readlines()

# Find line 50 (the closing of the 'creation lands in Plan' describe block)
for i, line in enumerate(lines):
    if line.strip() == "});" and i > 40 and i < 55:
        # Check if next line is empty and the one after is 'describe'
        if (
            i + 1 < len(lines)
            and lines[i + 1].strip() == ""
            and i + 2 < len(lines)
            and "orientation finalized" in lines[i + 2]
        ):
            print(f"Found closing brace at line {i + 1}")
            # Insert new tests before this closing brace
            new_tests = [
                "\n",
                " it('blank creation stamps projectOrigin created', async () => {\n",
                " const created = await useStudioStore.getState().createBlankProject();\n",
                " expect(created.projectOrigin).toBe('created');\n",
                " });\n",
                "\n",
                " it('template creation stamps projectOrigin template', async () => {\n",
                " const created = await useStudioStore.getState().createNewProject('phase4-workbench-lab');\n",
                " expect(created.projectOrigin).toBe('template');\n",
                " });\n",
                "\n",
                " it('import stamps projectOrigin imported and lands in editor', async () => {\n",
                " const json = JSON.stringify(useStudioStore.getState().activeProject!);\n",
                " const rec = JSON.parse(json);\n",
                " rec.id = `imported_${Date.now()}`;\n",
                " const imported = await useStudioStore.getState().importProjectRecord(rec);\n",
                " expect(imported.projectOrigin).toBe('imported');\n",
                " });\n",
            ]
            for j, test_line in enumerate(new_tests):
                lines.insert(i + j, test_line)
            print("Inserted new tests")
            break

with open(path, "w") as f:
    f.writelines(lines)
print("DONE")
