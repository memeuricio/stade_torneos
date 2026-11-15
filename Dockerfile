# ---- Build del sitio estático ----
FROM node:22-alpine AS build
WORKDIR /app

COPY . .

ARG API_URL_PROD=https://api.example.com
ARG API_URL_DEV=http://localhost:3002
ENV API_URL_PROD=$API_URL_PROD
ENV API_URL_DEV=$API_URL_DEV

RUN node scripts/build.mjs

# ---- Runtime: solo Nginx + archivos estáticos ----
FROM nginx:1.27-alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
