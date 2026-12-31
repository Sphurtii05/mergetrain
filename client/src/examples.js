export const exampleA = {
  title: "Rename database setting",
  edits: [
    { file: "database.json", path: "/connection", value: { databaseUrl: "mongodb://db.example/shop" } },
    { file: "orders.json", path: "/database/$ref", value: "database.json#/connection/databaseUrl" },
  ],
};

export const exampleB = {
  title: "Add reports database",
  edits: [
    { file: "database.json", path: "/reportsDatabase", value: { $ref: "database.json#/connection/dbUrl" } },
  ],
};
