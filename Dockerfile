FROM node:22-alpine AS build
WORKDIR /app
# Which edition of the explorer to build, "pledge" or "phoenix". The build reads it, as it reads VITE_EDITION
# locally; see editions/.
ARG VITE_EDITION=pledge
ENV VITE_EDITION=$VITE_EDITION
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile
COPY . .
RUN yarn build

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
