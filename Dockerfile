FROM node:26-alpine AS build
WORKDIR /app
RUN npm install --global yarn@1.22.22
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile
COPY . .

# Which edition of the explorer to build, "pledge", "phoenix" or "verona". The build reads it, as it reads VITE_EDITION
# locally; see editions/.
ARG VITE_EDITION=pledge
ARG VITE_BUILD_VERSION
ENV VITE_EDITION=$VITE_EDITION VITE_BUILD_VERSION=$VITE_BUILD_VERSION
RUN yarn build && sh scripts/archive-nginx.sh "$VITE_EDITION" > /app/default.conf.template

FROM nginxinc/nginx-unprivileged:1.27-alpine
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 NGINX_ENVSUBST_FILTER=^NGINX_LOCAL_RESOLVERS$
COPY --from=build /app/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
