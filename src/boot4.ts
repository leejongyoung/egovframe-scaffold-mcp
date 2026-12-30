// 개인 포크의 비교 실험입니다. eGovFrame 버전이나 공식 템플릿 고정 지점을 바꾸지 않습니다.
import type { TextEdit } from "./migrate.js";

export const BOOT_VERSIONS = ["4.1.4", "4.2.1"] as const;
export type BootVersion = (typeof BOOT_VERSIONS)[number];

export function bootLabel(version: BootVersion): string {
  if (!BOOT_VERSIONS.includes(version)) throw new Error(`bootVersion은 ${BOOT_VERSIONS.join(" 또는 ")}이어야 합니다.`);
  return `Spring Boot ${version} / Framework 7 · Java --release 17 (개인 포크 실험, 공식 지원 조합이 아닙니다)`;
}

function bootParent(version: BootVersion): string {
  return `<parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>${version}</version>
    <relativePath/>
  </parent>`;
}

// RTE MVC가 Log4j2를 제공합니다. Boot의 기본 Logback 바인딩과 역방향 브리지를 함께 넣지 않습니다.
const withoutLogging = `<exclusions>
        <exclusion>
          <groupId>org.springframework.boot</groupId>
          <artifactId>spring-boot-starter-logging</artifactId>
        </exclusion>
      </exclusions>`;

const mybatisSpring = `<dependency>
      <groupId>org.mybatis</groupId>
      <artifactId>mybatis-spring</artifactId>
      <version>4.0.0</version>
    </dependency>`;

/** 지문을 확인한 Initializr boot-web 5.1.0만 변환합니다. */
export function bootWebPom(pom: string, version: BootVersion): string {
  const parent = /<!-- eGovFramework Boot Parent 설정 -->\s*<parent>\s*<groupId>org\.egovframe\.boot<\/groupId>\s*<artifactId>egovframe-boot-starter-parent<\/artifactId>\s*<version>5\.1\.0<\/version>\s*<\/parent>/;
  if (!parent.test(pom)) throw new Error("boot-web 5.1.0 parent를 찾지 못했습니다.");
  return pom.replace(parent, bootParent(version))
    .replace("</java.version>", "</java.version>\n\t\t<maven.compiler.release>17</maven.compiler.release>\n\t\t<org.egovframe.rte.version>5.1.0</org.egovframe.rte.version>")
    .replace("<id>mvn2s</id>", "<id>central</id>").replace("https://repo1.maven.org/maven2/", "https://repo.maven.apache.org/maven2/")
    .replace("<dependencies>", `<dependencies>\n    ${mybatisSpring}`)
    .replace(/<artifactId>egovframe-rte-[\w-]+<\/artifactId>/g, "$&\n\t\t\t<version>${org.egovframe.rte.version}</version>")
    .replace("spring-boot-starter-web</artifactId>", "spring-boot-starter-webmvc</artifactId>")
    .replace("spring-boot-starter-test</artifactId>", "spring-boot-starter-webmvc-test</artifactId>")
    .replace(/<artifactId>spring-boot-starter-(thymeleaf|validation|actuator|webmvc-test)<\/artifactId>/g, `$&\n      ${withoutLogging}`);
}

// 원본 boot-web에는 테스트가 없어 생성물만으로도 실제 MVC·MyBatis·HSQL 경로를 확인할 수 있게 합니다.
export const BOOT_WEB_TEST = `package egovframework.example;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class BootWebTest {
  @LocalServerPort int port;

  @Test void exerciseSample() throws Exception {
    var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/")).build();
    var response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
    assertEquals(200, response.statusCode());
    assertTrue(response.body().contains("SAMPLE-00"), "내장 HSQL 게시글을 렌더링해야 합니다.");
  }
}
`;

/** 기존 parent나 BOM을 덮어쓰지 않고, 독립적인 Maven JAR 예제에만 Boot 관리를 추가합니다. */
export function bootMigrationEdits(pom: string, version: BootVersion): TextEdit[] {
  const xml = pom.replace(/<!--[\s\S]*?-->/g, (comment) => " ".repeat(comment.length));
  const parent = /<parent>[\s\S]*?<\/parent>/.exec(xml);
  const model = /<modelVersion>4\.0\.0<\/modelVersion>/.exec(xml);
  const deps = /<dependencies>/.exec(xml);
  const packaging = xml.match(/<packaging>\s*([^<]+)<\/packaging>/)?.[1].trim() ?? "jar";
  if (!model || !deps || /<(?:modules|profiles|dependencyManagement)>/.test(xml) || packaging !== "jar")
    throw new Error("bootVersion은 별도 BOM이나 프로필이 없는 단일 Maven JAR에서만 선택할 수 있습니다.");
  if (parent) {
    const current = parent[0].match(/<groupId>org\.springframework\.boot<\/groupId>\s*<artifactId>spring-boot-starter-parent<\/artifactId>\s*<version>([^<]+)<\/version>/)?.[1];
    if (!current || !BOOT_VERSIONS.some((v) => v === current)) throw new Error("기존 parent는 자동으로 교체하지 않습니다.");
    if (current === version) return [];
    const start = parent.index + parent[0].indexOf(current);
    return [{ start, end: start + current.length, replacement: version }];
  }
  if (/<groupId>org\.springframework\.boot<\/groupId>|<artifactId>mybatis-spring<\/artifactId>|<spring-framework.version>/.test(xml))
    throw new Error("기존 Boot, Framework 또는 MyBatis-Spring 버전을 먼저 정리해야 합니다.");
  const insertAfter = (match: RegExpExecArray, replacement: string) => {
    const start = match.index + match[0].length;
    return { start, end: start, replacement };
  };
  const edits = [
    insertAfter(model, `\n  ${bootParent(version)}`),
    insertAfter(deps, `
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
      ${withoutLogging}
    </dependency>${/psl[.-]dataaccess<\/artifactId>/.test(xml) ? `\n    ${mybatisSpring}` : ""}`),
  ];
  const repositories = /<repositories>/.exec(xml);
  if (repositories && !/<id>central<\/id>/.test(xml)) edits.push(insertAfter(repositories, `
    <repository>
      <id>central</id>
      <url>https://repo.maven.apache.org/maven2/</url>
    </repository>`));
  return edits;
}
