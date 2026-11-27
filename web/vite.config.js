import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function babelPluginAddDataPath({ types: t }) {
  const projectRoot = __dirname;

  return {
    name: "babel-plugin-add-data-path",
    visitor: {
      JSXOpeningElement(nodePath, state) {
        const { node } = nodePath;

        // Only process native HTML elements
        if (!t.isJSXIdentifier(node.name)) return;

        const tagName = node.name.name;

        if (typeof tagName !== "string" || tagName !== tagName.toLowerCase()) {
          return;
        }

        const filename = state.file?.opts?.filename;

        if (!filename) return;

        // Generate a relative path from the project root
        const relativePath = path
          .relative(projectRoot, filename)
          .split(path.sep)
          .join("/");

        // Check whether the data-path attribute already exists
        const hasDataPath = node.attributes.some(
          (attr) => t.isJSXAttribute(attr) && attr.name.name === "data-path",
        );

        if (!hasDataPath) {
          // Add the data-path attribute
          node.attributes.push(
            t.jsxAttribute(
              t.jsxIdentifier("data-path"),
              t.stringLiteral(relativePath),
            ),
          );
        }
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  return {
    plugins: [
      react({
        babel: {
          plugins: mode === "development" ? [babelPluginAddDataPath] : [],
        },
      }),
    ],

    // Path aliases
    resolve: {
      alias: {
        "@components": path.resolve(__dirname, "./src/components"),
        "@images": path.resolve(__dirname, "./src/assets/images"),
        "@constants": path.resolve(__dirname, "./src/constants"),
        "@context": path.resolve(__dirname, "./src/context"),
        "@assets": path.resolve(__dirname, "./src/assets"),
        "@views": path.resolve(__dirname, "./src/views"),
        "@utils": path.resolve(__dirname, "./src/utils"),
        "@ds": path.resolve(__dirname, "./src/ds"),
      },
    },

    // Development server configuration
    server: {
      // Bind to IPv4 to avoid localhost resolution issues on macOS
      host: "127.0.0.1",
      port: 5016,
      strictPort: true,

      // Forward API requests to the Go backend
      proxy: {
        "/api": {
          target: "http://localhost:8016",
          changeOrigin: true,
        },
      },
    },
  };
});
