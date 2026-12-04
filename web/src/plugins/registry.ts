import type { ComponentType } from 'react'
import type { PluginViewProps } from './sdk/types'

type PluginLoader = () => Promise<{ default: ComponentType<PluginViewProps> }>

// Carregamento estritamente sob demanda (lazy import) por plugin.
// Nenhum módulo do ecossistema é carregado durante a inicialização do CatHub.
export const PLUGIN_LOADERS: Record<string, PluginLoader> = {
  // Conhecimento e pesquisa
  catpedia: () => import('./catalog/catpedia/view'),
  catdictionary: () => import('./catalog/catdictionary/view'),
  catbooks: () => import('./catalog/catbooks/view'),
  catresearch: () => import('./catalog/catresearch/view'),
  catdev: () => import('./catalog/catdev/view'),

  // Idiomas e comunicação
  cattranslate: () => import('./catalog/cattranslate/view'),
  catlanguages: () => import('./catalog/catlanguages/view'),
  catvoice: () => import('./catalog/catvoice/view'),
  catgrammar: () => import('./catalog/catgrammar/view'),

  // Geografia e astronomia
  catmaps: () => import('./catalog/catmaps/view'),
  catnavigation: () => import('./catalog/catnavigation/view'),
  catcountries: () => import('./catalog/catcountries/view'),
  catweather: () => import('./catalog/catweather/view'),
  catastronomy: () => import('./catalog/catastronomy/view'),
  catspace: () => import('./catalog/catspace/view'),

  // Ciência e matemática
  catcalculator: () => import('./catalog/catcalculator/view'),
  catmath: () => import('./catalog/catmath/view'),
  catchemistry: () => import('./catalog/catchemistry/view'),
  catconverter: () => import('./catalog/catconverter/view'),
  catstatistics: () => import('./catalog/catstatistics/view'),
  catphysics: () => import('./catalog/catphysics/view'),

  // Tecnologia e segurança cibernética
  catcyber: () => import('./catalog/catcyber/view'),
  catit: () => import('./catalog/catit/view'),
  catnetwork: () => import('./catalog/catnetwork/view'),
  catregex: () => import('./catalog/catregex/view'),
  catapi: () => import('./catalog/catapi/view'),
  catdatabase: () => import('./catalog/catdatabase/view'),
  catterminal: () => import('./catalog/catterminal/view'),
  catgit: () => import('./catalog/catgit/view'),

  // Multimídia e documentos
  catmedia: () => import('./catalog/catmedia/view'),
  catimage: () => import('./catalog/catimage/view'),
  catocr: () => import('./catalog/catocr/view'),
  catpdf: () => import('./catalog/catpdf/view'),
  catreader: () => import('./catalog/catreader/view'),
  cataudio: () => import('./catalog/cataudio/view'),

  // Dados e economia
  cateconomy: () => import('./catalog/cateconomy/view'),
  catcurrency: () => import('./catalog/catcurrency/view'),
  catdata: () => import('./catalog/catdata/view'),
  catcharts: () => import('./catalog/catcharts/view')
}

export const ECOSYSTEM_PLUGIN_IDS = Object.keys(PLUGIN_LOADERS)
