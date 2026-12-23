# Build the C++ simulation bridge and Spring Boot backend together.
FROM maven:3.9-eclipse-temurin-21 AS build

WORKDIR /workspace
RUN apt-get update && apt-get install -y --no-install-recommends g++ make && rm -rf /var/lib/apt/lists/*

COPY engine ./engine
COPY backend ./backend

RUN make -C engine
RUN mvn -q -f backend/pom.xml package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app

COPY --from=build /workspace/backend/target/netguard-backend-1.0.0.jar /app/netguard-backend.jar
COPY --from=build /workspace/engine/netguard_bridge /app/engine/netguard_bridge

ENV NETGUARD_ENGINE_PATH=/app/engine/netguard_bridge
EXPOSE 8080

ENTRYPOINT ["java", "-jar", "/app/netguard-backend.jar"]
