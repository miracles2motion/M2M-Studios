path = "src/data/starterProjects.ts"
with open(path, "r", newline="") as f:
    lines = f.readlines()

# Find the return statement in createBlankProjectRecord and add projectOrigin: 'created'
for i, line in enumerate(lines):
    if "return {" in line and i > 0:
        # Check if this is inside createBlankProjectRecord by looking at context
        # Look for 'id,' in the next few lines
        context = "".join(lines[i : i + 5])
        if "id," in context and "createdAt:" in context and "doc:" in context:
            # This is createBlankProjectRecord
            # Find the line with 'id,' and add projectOrigin after it
            for j in range(i, min(i + 10, len(lines))):
                if lines[j].strip() == "id,":
                    indent = lines[j][: len(lines[j]) - len(lines[j].lstrip())]
                    lines.insert(j + 1, indent + "projectOrigin: 'created',\n")
                    print(f"Added projectOrigin: created after line {j}")
                    break
            break

with open(path, "w", newline="") as f:
    f.writelines(lines)
print("DONE")
