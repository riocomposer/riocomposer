import "./style.css";

const root = document.getElementById("app");

if (root) {
  const heading = document.createElement("h1");
  heading.textContent = "Riocomposer";

  const info = document.createElement("p");
  root.append(heading, info);

  window.riocomposer.getVersion().then((version) => {
    info.textContent = `v${version} on ${window.riocomposer.platform}`;
  });
}
