import { lazy } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Home } from '../pages/Home'
import { NotFound } from '../pages/NotFound'
import { PDF_TOOLS, TOOLS } from '../features/tools'
import { SHARE_PATH } from '../pwa/messages'
import { Layout } from './Layout'

// Each tool is its own chunk, so engines added to a tool never reach Home.
const VideoPage = lazy(() => import('../features/video/VideoPage'))
const PicturesPage = lazy(() => import('../features/pictures/PicturesPage'))
const AudioPage = lazy(() => import('../features/audio/AudioPage'))
const PdfHub = lazy(() => import('../features/pdf/PdfHub'))
const PdfToolPage = lazy(() => import('../features/pdf/PdfToolPage'))
const About = lazy(() => import('../pages/About'))
const Share = lazy(() => import('../pages/Share'))

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="/video" element={<VideoPage />} />
        <Route path="/pictures" element={<PicturesPage />} />
        <Route path="/audio" element={<AudioPage />} />
        <Route path="/pdf" element={<PdfHub />} />
        {PDF_TOOLS.map((id) => (
          <Route key={id} path={TOOLS[id].path} element={<PdfToolPage key={id} tool={id} />} />
        ))}
        <Route path="/about" element={<About />} />
        <Route path={SHARE_PATH} element={<Share />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
