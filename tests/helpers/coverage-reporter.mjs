import path from "node:path";

export default async function* reporter(source) {

  let coverage;
  let summary;

  for await (const event of source) {

    if (event.type === "test:coverage") {
      coverage = event.data.summary;
    }

    if (
      event.type === "test:summary" &&
      event.data.file === undefined
    ) {
      summary = event.data;
    }
  }

  if (!coverage || !summary) {
    throw new Error("Coverage events missing");
  }

  yield JSON.stringify({
    generatedAt: new Date().toISOString(),
    success: summary.success,
    tests: summary.counts,
    totals: coverage.totals,
    files: coverage.files.map(file => ({
      ...file,
      path: path.relative(
        coverage.workingDirectory || process.cwd(),
        file.path
      ).replaceAll("\\", "/")
    }))
  }, null, 2);
}
