
const fs = require("fs");
const path = require("path");

// Folder containing the files to rename
const folder = process.argv[2] || ".";

// Custom filename transformation
function transform(filename) {
    const ext = path.extname(filename);
    const name = path.basename(filename, ext);

    return name.replace(/^s/,"").replace(/^i/,"").replace(/^x/,"").replace("-o","-").replace("_","-").replace("-vsmogon","") + ".png"
}

const files = fs.readdirSync(folder);

for (const file of files) {
    const oldPath = path.join(folder, file);

    // Only rename files, not directories
    if (!fs.statSync(oldPath).isFile()) continue;

    const newName = transform(file);
    const newPath = path.join(folder, newName);

    if (/(-a\.png)$/.test(file) & files.includes(file.replace(/(-a\.png)$/,".png"))) {
        fs.unlink(oldPath, (err => {
            if (err) console.log(err);
            else console.log("\nDeleted file:", oldPath);
            }))
        continue
    }

    if (file === newName) continue;

    if (fs.existsSync(newPath)) {
        console.warn(`Skipped: ${file} -> ${newName} (already exists)`);
        continue;
    }

    fs.renameSync(oldPath, newPath);
    console.log(`${file} -> ${newName}`);
}
