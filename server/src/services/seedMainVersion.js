export const initialMainFiles = {
  "database.json": { connection: { dbUrl: "mongodb://db.example/shop" } },
  "orders.json": {
    port: 4001,
    database: { $ref: "database.json#/connection/dbUrl" },
  },
};

export async function seedMainVersion(MainVersion) {
  if (await MainVersion.findOne({})) return { created: false };
  const main = await MainVersion.create({
    versionNumber: 1,
    files: JSON.stringify(initialMainFiles),
  });
  return { created: true, main };
}
