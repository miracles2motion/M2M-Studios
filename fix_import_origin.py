path = "src/store/studioStore.ts"
with open(path, "r", newline="") as f:
    lines = f.readlines()

# Find the line with '...record,' and insert projectOrigin after it
for i, line in enumerate(lines):
    if "...record," in line and "sanitizedRecord" not in line:
        print(f"Found at line {i}: {repr(line)}")
        # Insert projectOrigin: 'imported' after this line
        indent = line[: len(line) - len(line.lstrip())]
        lines.insert(i + 1, indent + "projectOrigin: 'imported',\n")
        print(f"Inserted: {repr(lines[i + 1])}")
        break

with open(path, "w", newline="") as f:
    f.writelines(lines)
print("DONE")
