require('reflect-metadata');
const { default: dataSource } = require('./dist/database/data-source');

async function start() {
  await dataSource.initialize();
  try {
    const migrations = await dataSource.runMigrations();
    console.log(`Applied ${migrations.length} database migration(s)`);
  } finally {
    await dataSource.destroy();
  }

  require('./dist/main');
}

start().catch((error) => {
  console.error(`Production startup failed: ${error.message}`);
  process.exitCode = 1;
});
