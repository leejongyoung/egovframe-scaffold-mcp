// npm run test:migrate-integration -- 4.1.4 17
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyMigration, createProject, parseJUnitXml, verifyMigration } from "../dist/index.js";

// 두 프로젝트가 서로 다른 RTE를 유지하면서 선택한 Boot BOM과 JVM을 실제로 사용하는지 확인합니다.
function verifyJar(dir, mainClass, testClass, bootVersion, java) {
  const framework = { "4.1.4": "7.0.12", "4.2.1": "7.1.1" }[bootVersion];
  const testDir = path.join(dir, "src/test/java/egovframework/example");
  mkdirSync(testDir, { recursive: true });
  writeFileSync(path.join(testDir, "RuntimeVersionsTest.java"), `package egovframework.example;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import org.springframework.boot.SpringBootVersion;
import org.springframework.core.SpringVersion;

class RuntimeVersionsTest {
  @Test void runtimeVersions() {
    assertEquals("${java}", System.getProperty("java.specification.version"));
    assertEquals("${bootVersion}", SpringBootVersion.getVersion());
    assertEquals("${framework}", SpringVersion.getVersion());
  }
}
`);
  const args = ["-B", "-ntp", "-DfailIfNoTests=true", "clean", "verify"];
  const mvn = process.env.MAVEN_CMD || (process.platform === "win32" ? "mvn.cmd" : "mvn");
  const options = { cwd: dir, stdio: "inherit", timeout: 600_000 };
  if (process.platform === "win32") execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", mvn, ...args], options);
  else execFileSync(mvn, args, options);
  for (const [suite, method] of [[testClass, "exerciseSample"], ["RuntimeVersionsTest", "runtimeVersions"]]) {
    const reportFile = `TEST-egovframework.example.${suite}.xml`;
    const report = parseJUnitXml(readFileSync(path.join(dir, "target/surefire-reports", reportFile), "utf8"), reportFile);
    assert.deepEqual(report.cases.map((c) => c.name), [method]);
    assert.equal(report.suite.skipped + report.suite.failures + report.suite.errors, 0);
  }
  assert.equal(readFileSync(path.join(dir, `target/classes/egovframework/example/${mainClass}.class`)).readUInt16BE(6), 61);
}

export async function verifyBootProjects(projectDir, bootVersion, java) {
  assert.ok(["17", "21", "25"].includes(java), "실행 JDK를 17, 21, 25 중에서 선택합니다.");
  const migration = { projectDir, bootVersion };
  const original = readFileSync(path.join(projectDir, "pom.xml"), "utf8");
  const preview = await applyMigration(migration);
  assert.equal(preview.sourceEra, "3.x");
  assert.equal(readFileSync(path.join(projectDir, "pom.xml"), "utf8"), original);
  const applied = await applyMigration({ ...migration, dryRun: false });
  assert.deepEqual(applied.files, preview.files);
  assert.deepEqual(applied.conflicts, []);
  assert.equal(applied.remaining.auto + applied.remaining.manual, 0);
  assert.equal(readFileSync(path.join(applied.backupDir, "pom.xml"), "utf8"), original);
  assert.equal((await applyMigration(migration)).applied.files, 0);
  const testDir = path.join(projectDir, "src/test/java/egovframework/example");
  mkdirSync(testDir, { recursive: true });
  writeFileSync(path.join(testDir, "MigratedServiceTest.java"), `package egovframework.example;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import egovframework.example.sample.service.impl.SampleServiceImpl;
import org.springframework.mock.web.MockHttpServletRequest;

class MigratedServiceTest {
  @Test void exerciseSample() throws Exception {
    var service = new SampleServiceImpl();
    assertEquals("한글", service.selectSampleList("한글").get(0).get("keyword"));
    var request = new MockHttpServletRequest();
    request.setParameter("pageIndex", "3");
    assertEquals(20, service.paging(request).getFirstRecordIndex());
  }
}
`);
  verifyJar(projectDir, "sample/service/impl/SampleServiceImpl", "MigratedServiceTest", bootVersion, java);
  const verification = await verifyMigration(migration);
  assert.equal(verification.build.success, true, verification.build.reason);

  const created = await createProject({ outputDir: projectDir, template: "boot-web", database: "hsql", groupId: "egovframework.example", projectName: "boot-web", bootVersion });
  assert.equal(created.archiveVerified, true);
  verifyJar(created.projectPath, "EgovBootApplication", "BootWebTest", bootVersion, java);
  assert.ok(existsSync(path.join(created.projectPath, "target/boot-web-1.0.0.jar")));
  console.log(`Boot ${bootVersion} / JDK ${java}: migration 2, boot-web 2 (release 17)`);
}
