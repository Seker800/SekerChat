import {
  si7zip,
  siAutodesk,
  siAutodeskmaya,
  siBlender,
  siCinema4d,
  siFigma,
  siGimp,
  siHoudini,
  siKrita,
  siNuke,
  siUnity,
  siUnrealengine,
} from 'simple-icons';

interface FileIconProps {
  filename: string;
  size?: number;
}

/** Brand icons from simple-icons, keyed by lower-case file extension */
const branded: Record<string, string> = {
  blend: siBlender.path,
  zip: si7zip.path,
  rar: si7zip.path,
  '7z': si7zip.path,
  tar: si7zip.path,
  gz: si7zip.path,
  max: siAutodesk.path,
  ma: siAutodeskmaya.path,
  mb: siAutodeskmaya.path,
  c4d: siCinema4d.path,
  hip: siHoudini.path,
  hda: siHoudini.path,
  nk: siNuke.path,
  fbx: siAutodesk.path,
  unitypackage: siUnity.path,
  uasset: siUnrealengine.path,
  umap: siUnrealengine.path,
  fig: siFigma.path,
  kra: siKrita.path,
  xcf: siGimp.path,
};

const typeColors: Record<string, string> = {
  PDF: '#cb4545', XLS: '#208057', XLSX: '#208057', CSV: '#208057',
  PSD: '#165891', PPT: '#bb5422', PPTX: '#bb5422', ZIP: '#81673d',
  RAR: '#81673d', '7Z': '#81673d', PNG: '#7161b6', JPG: '#7161b6', JPEG: '#7161b6',
};

export function FileIcon({ filename, size = 40 }: FileIconProps) {
  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot + 1).toUpperCase() : '';

  const path = branded[ext.toLowerCase()];
  const color = typeColors[ext] ?? '#266ec1';
  const label = ext.slice(0, 4) || 'FILE';

  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <path fill="#f5f7fb" stroke="#cad2df" strokeWidth=".6"
        d="M9 1h15l10 10v24q0 4-4 4H9q-4 0-4-4V5q0-4 4-4Z" />
      <path fill="#cbd5e2" d="M24 1v7q0 3 3 3h7Z" />
      {path ? (
        <path fill={color} transform="translate(10 14) scale(.79)" d={path} />
      ) : (
        <>
          <rect x="2" y="17" width="33" height="15" rx="3.5" fill={color} />
          <text x="18.5" y="28" fill="white" textAnchor="middle"
            fontSize={label.length <= 3 ? 10 : 9} fontWeight="700">{label}</text>
        </>
      )}
    </svg>
  );
}
