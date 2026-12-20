# Build once, deploy many: no configuration is baked in; everything comes from env vars.
FROM eclipse-temurin:25-jdk AS build
WORKDIR /workspace
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN ./mvnw -B -q dependency:go-offline
COPY src src
# Tests run in the `server` CI job (and `npm run server:test`); the image build skips them.
RUN ./mvnw -B -q -DskipTests package

FROM eclipse-temurin:25-jre
# Security fixes released after the base image was built (found by the Trivy job), and no tools
# the service doesn't use (pebble, a Go process manager, brought its own vulnerabilities).
# A fixed uid, the same the Helm chart runs it as.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/bin/pebble \
    && groupadd --system --gid 10001 app && useradd --system --uid 10001 --gid app app
WORKDIR /app
COPY --from=build /workspace/target/finance-bff.jar app.jar
USER app
EXPOSE 8080 8081
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/app.jar"]
