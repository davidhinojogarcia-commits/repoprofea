import assert from "node:assert/strict";
import { extractProjectIdentity, normalizeProjectCode, projectIdentity } from "../src/lib/workProjectIdentity";

assert.equal(normalizeProjectCode(" 11002-gr "), "11002 GR");
assert.equal(normalizeProjectCode("EE 11096"), "11096 EE");
assert.deepEqual(extractProjectIdentity("Código de la obra: 11002 GR\nTítulo del proyecto: Acondicionamiento, pavimentación y mejora\nMunicipio: Arcos"), {code:"11002 GR",title:"Acondicionamiento, pavimentación y mejora"});
assert.deepEqual(extractProjectIdentity("", {codigoObra:"11096EE",tituloProyecto:"Mejora de espacios públicos"}), {code:"11096 EE",title:"Mejora de espacios públicos"});
assert.deepEqual(extractProjectIdentity("Expediente: 12345\nTítulo del proyecto: Reforma"), {code:"",title:"Reforma"});
assert.deepEqual(projectIdentity({nombre:"11017 GR ACONDICIONAMIENTO DE CALLE"}), {code:"11017 GR",title:"ACONDICIONAMIENTO DE CALLE"});
assert.deepEqual(projectIdentity({nombre:"11002 GR",codigo:"11002 GR"}), {code:"11002 GR",title:""});
assert.deepEqual(projectIdentity({nombre:"11002 GR – Título anterior",codigo:"11002 GR",tituloProyecto:"Título corregido"}), {code:"11002 GR",title:"Título corregido"});
assert.deepEqual(projectIdentity({nombre:"Embellecimiento núcleo urbano"}), {code:"",title:"Embellecimiento núcleo urbano"});
console.log("Identificación de proyectos: 8 pruebas superadas.");
