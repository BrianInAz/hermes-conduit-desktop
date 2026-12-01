export function sliceUuid(appId: string, cpuType: number): Buffer
export function readUuids(binary: Buffer): { cpuType: number; uuid: string }[]
export function setUuids(binary: Buffer, appId: string): Buffer
export default function afterPack(context: {
  electronPlatformName: string
  appOutDir: string
  packager: { appInfo: { productFilename: string; id: string } }
}): Promise<void>
