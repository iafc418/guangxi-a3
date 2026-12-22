# ---------- 构建阶段 ----------
FROM node:24-bookworm-slim AS build
WORKDIR /repo

# 启用 corepack 以获得与本地一致的 pnpm
RUN corepack enable && corepack prepare pnpm@12.14.0 --activate

# 先安装依赖（利用缓存�?COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/rules/package.json packages/rules/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

# 拷贝源码并构建前�?COPY packages/rules packages/rules
COPY apps/server apps/server
COPY apps/web apps/web
COPY scripts scripts
RUN pnpm --filter @gx-a3/web build

# ---------- 运行阶段 ----------
FROM node:24-bookworm-slim AS runtime
WORKDIR /repo
ENV NODE_ENV=production

RUN corepack enable && corepack prepare pnpm@12.14.0 --activate

COPY --from=build /repo/package.json /repo/pnpm-lock.yaml /repo/pnpm-workspace.yaml /repo/tsconfig.base.json ./
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages/rules ./packages/rules
COPY --from=build /repo/apps/server ./apps/server
COPY --from=build /repo/apps/web/dist ./apps/web/dist
# pnpm workspace 链接（apps/server/node_modules 等）
COPY --from=build /repo/apps/web/package.json ./apps/web/package.json

# �?root 运行；SQLite 数据目录
RUN mkdir -p /repo/data && chown -R node:node /repo

USER node
ENV PORT=8787 HOST=0.0.0.0 SQLITE_PATH=/repo/data/gx-a3.sqlite WEB_DIST=/repo/apps/web/dist
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "node_modules/tsx/dist/cli.mjs", "apps/server/src/index.ts"]
