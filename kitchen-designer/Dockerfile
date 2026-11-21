# Build stage
FROM node:22-alpine3.20 AS builder

# Accept git commit as build arg for cache versioning
ARG GIT_COMMIT=dev

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install the versions package-lock.json pins (it is no longer in .dockerignore),
# so a build never picks up a newer or broken release by surprise. Not npm ci:
# the image's npm 10 and a developer's npm 11 disagree on one optional package.
RUN npm install --no-audit --no-fund

# Copy application files
COPY . .

# Append the git commit to the service worker cache name for automatic cache
# busting. The version in public/sw.js is kept, so bumping it there still
# gives a new name when GIT_COMMIT is not passed (it defaults to "dev").
RUN sed -i "s/gudino-admin-v[0-9]*/&-${GIT_COMMIT}/" public/sw.js

# Build the React app (no source maps: they would publish the source comments)
ENV GENERATE_SOURCEMAP=false
RUN npm run build

# Production stage
FROM nginx:alpine

# Copy custom nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy built app from builder with ownership (single operation)
COPY --from=builder --chown=nginx:nginx /app/build /usr/share/nginx/html

# Set ownership on nginx runtime directories
RUN chown -R nginx:nginx /var/cache/nginx /var/log/nginx /etc/nginx/conf.d && \
    touch /var/run/nginx.pid && \
    chown nginx:nginx /var/run/nginx.pid

USER nginx

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
