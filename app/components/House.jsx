export default function House({ device, online }) {
  const angle = Number.isFinite(device.servoAngle) ? Math.max(0, Math.min(180, device.servoAngle)) : null;
  const open = ['OPEN', 'WAITING'].includes(device.status);
  const progress = online ? angle !== null ? angle / 180 : open ? 1 : device.status === 'CLOSED' ? 0 : null : null;
  return <div className={`model-scene ${progress === null ? 'model-unknown' : ''}`} role="img" aria-label="Гаражийн servo төлөв">
    <div className="model-platform" />
    <div className="model-house">
      <div className="model-interior" />
      <div className="model-wall" />
      <div className="model-parapet left" /><div className="model-parapet right" />
      <div className="model-terrace" />
      <div className="model-sensor"><i /><i /></div>
      <div className="model-entry"><i /></div>
      <div className="model-garage"><div className="model-door" style={{ transform: `translateY(-${(progress ?? 0) * 96}%)` }} /></div>
      <span className="model-edge left" /><span className="model-edge right" />
    </div>
    <span className="model-caption">40 × 40 см</span>
  </div>;
}
