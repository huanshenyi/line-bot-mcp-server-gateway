# Build stage
FROM node:20-alpine AS builder
WORKDIR /app
COPY lambda/package*.json ./
COPY lambda/tsconfig.json ./
RUN npm ci
COPY lambda/src/ ./src/
RUN npm run build

# Release stage - AWS Lambda base image (includes RIC)
FROM public.ecr.aws/lambda/nodejs:20
COPY --from=builder /app/dist ${LAMBDA_TASK_ROOT}/dist
COPY --from=builder /app/node_modules ${LAMBDA_TASK_ROOT}/node_modules
CMD ["dist/handler.handler"]
