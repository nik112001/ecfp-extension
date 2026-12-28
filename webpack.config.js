/* eslint-disable @typescript-eslint/no-var-requires */
const path = require("path");

const isProd = process.env.NODE_ENV === "production";

module.exports = {
  entry: {
    content: path.resolve(__dirname, "src/content.ts"),
    background: path.resolve(__dirname, "src/background.ts"),
  },
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "[name].js",
    clean: true,
  },
  resolve: {
    extensions: [".ts", ".js"],
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        use: "ts-loader",
        exclude: /node_modules/,
      },
    ],
  },
  devtool: isProd ? false : "inline-source-map",
  mode: isProd ? "production" : "development",
};
