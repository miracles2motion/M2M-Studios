path = "src/data/starterProjects.ts"
with open(path, "r", newline="") as f:
    lines = f.readlines()

# Find the return statement in createStarterProjectRecord (around line 2823)
# and add projectOrigin: 'template' after id,
for i, line in enumerate(lines):
    if i >= 2822 and i <= 2830 and line.strip() == "id,":
        indent = line[: len(line) - len(line.lstrip())]
        lines.insert(i + 1, indent + "projectOrigin: 'template',\n")
        print(f"Added projectOrigin: template after line {i}")
        break

with open(path, "w", newline="") as f:
    f.writelines(lines)
print("DONE")
