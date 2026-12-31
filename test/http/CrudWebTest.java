package egovframework.example;

import static org.junit.jupiter.api.Assertions.*;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import javax.sql.DataSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.ibatis.session.SqlSessionFactory;
import org.egovframe.rte.fdl.cmmn.trace.LeaveaTrace;
import org.egovframe.rte.fdl.cmmn.trace.handler.DefaultTraceHandler;
import org.egovframe.rte.fdl.cmmn.trace.handler.TraceHandler;
import org.egovframe.rte.fdl.cmmn.trace.manager.DefaultTraceHandleManager;
import org.egovframe.rte.fdl.cmmn.trace.manager.TraceHandlerService;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.SqlSessionFactoryBean;
import org.springframework.boot.autoconfigure.web.servlet.DispatcherServletAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.ServletWebServerFactoryAutoConfiguration;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseBuilder;
import org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseType;
import org.springframework.util.AntPathMatcher;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

class CrudWebTest {
    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    @ComponentScan({"egovframework.example.board", "egovframework.example.notice", "egovframework.example.faq"})
    @Import({CrudMapperConfig.class, ServletWebServerFactoryAutoConfiguration.class, DispatcherServletAutoConfiguration.class})
    static class Web {
        @Bean
        LeaveaTrace leaveaTrace() {
            var manager = new DefaultTraceHandleManager();
            manager.setReqExpMatcher(new AntPathMatcher());
            manager.setPatterns(new String[]{"*"});
            manager.setHandlers(new TraceHandler[]{new DefaultTraceHandler()});
            var trace = new LeaveaTrace();
            trace.setTraceHandlerServices(new TraceHandlerService[]{manager});
            return trace;
        }

        @Bean
        DataSource dataSource() {
            return new EmbeddedDatabaseBuilder().generateUniqueName(true).setType(EmbeddedDatabaseType.HSQL)
                .addScript("classpath:crud.sql").build();
        }

        @Bean
        SqlSessionFactory sqlSessionFactory(DataSource dataSource) throws Exception {
            var factory = new SqlSessionFactoryBean();
            factory.setDataSource(dataSource);
            factory.setMapperLocations(new PathMatchingResourcePatternResolver()
                .getResources("classpath:/egovframework/mapper/egovframework/example/**/*_mapper.xml"));
            return factory.getObject();
        }
    }

    private final HttpClient http = HttpClient.newHttpClient();
    private final ObjectMapper json = new ObjectMapper();
    private String base;

    private JsonNode send(String method, String path, String body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(base + path)).timeout(Duration.ofSeconds(15))
            .header("Content-Type", "application/json").method(method, body == null
                ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build();
        var response = http.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), () -> method + " " + path + ": " + response.body());
        return json.readTree(response.body());
    }

    @Test
    void throughDispatcherServlet() throws Exception {
        try (var app = new SpringApplicationBuilder(Web.class).run("--server.address=127.0.0.1", "--server.port=0", "--spring.config.name=crud-http")) {
            base = "http://127.0.0.1:" + ((ServletWebServerApplicationContext) app).getWebServer().getPort() + "/api/";
            send("POST", "board", "{\"title\":\"게시글\"}");
            var boards = send("GET", "board", null);
            assertEquals(1, boards.size());
            var key = boards.get(0).required("boardId");
            assertTrue(key.isIntegralNumber());
            String board = "{\"boardId\":" + key;
            assertEquals("게시글", send("POST", "board/detail", board + "}").required("title").asText());
            send("PUT", "board", board + ",\"title\":\"수정한 글\"}");
            assertEquals("수정한 글", send("GET", "board", null).get(0).required("title").asText());
            send("DELETE", "board", board + "}");
            assertEquals(json.createArrayNode(), send("GET", "board", null));

            send("POST", "notice", "{\"subject\":\"주간 공지\",\"amount\":1250.35}");
            send("POST", "notice", "{\"subject\":\"일정\",\"writer\":\"office\"}");
            var notices = send("GET", "notice?searchCondition=WRITER&searchKeyword=anon", null);
            assertEquals(1, notices.size());
            assertEquals("주간 공지", notices.get(0).required("subject").asText());
            assertEquals("anon, (guest)", notices.get(0).required("writer").asText());
            assertEquals("1250.35", notices.get(0).required("amount").asText());

            for (int id = 7; id > 0; id--) {
                send("POST", "faq", "{\"faqId\":" + id + ",\"question\":\"설치 " + id + "\"}");
            }
            var first = send("GET", "faq?page=0&size=0", null);
            assertEquals(1, first.required("page").intValue());
            assertEquals(1, first.required("size").intValue());
            assertEquals(1, first.at("/content/0/faqId").intValue());
            var last = send("GET", "faq?page=2&size=5", null);
            assertEquals(7, last.required("totalCount").intValue());
            assertEquals(2, last.required("content").size());
            assertEquals(6, last.at("/content/0/faqId").intValue());
            assertEquals(7, last.at("/content/1/faqId").intValue());
            assertEquals(100, send("GET", "faq?size=101", null).required("size").intValue());
        }
    }
}
