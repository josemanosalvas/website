import code from './shaders/wool.wgsl';

// Opening the device can stall WebGL. Leave the pipelines and buffers to Engine.
export async function openDevice() {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'low-power' });
  if (!adapter || adapter.info?.isFallbackAdapter) return;
  return adapter.requestDevice();
}

export async function woolDevice(device, geometry, lost) {
  if (!device) return;
  device.onuncapturederror = lost;
  device.lost.then(lost);
  try {
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext('webgpu');
    const format = navigator.gpu.getPreferredCanvasFormat();
    const module = device.createShaderModule({ code });
    const render = (entryPoint, buffers = []) => device.createRenderPipelineAsync({
      layout: 'auto', vertex: { module, entryPoint, buffers },
      fragment: { module, entryPoint: 'paint', targets: [{ format }] },
      depthStencil: { depthWriteEnabled: true, depthCompare: 'less', format: 'depth24plus' },
    });
    const [comb, shell, thread] = await Promise.all([
      device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'comb' } }),
      render('shell', [{ arrayStride: 24, attributes: [0, 1].map(i =>
        ({ shaderLocation: i, offset: 12 * i, format: 'float32x3' })) }]),
      render('thread'),
    ]);
    const usage = GPUBufferUsage;
    function upload(data, kind) {
      const buffer = device.createBuffer({ size: data.byteLength, usage: kind, mappedAtCreation: true });
      new data.constructor(buffer.getMappedRange()).set(data);
      buffer.unmap();
      return buffer;
    }
    const [ring, yarn] = await geometry();
    const points = upload(ring.points, usage.VERTEX);
    const faces = upload(ring.faces, usage.INDEX);
    const count = yarn.points.length / 18, indices = ring.faces.length;
    const params = new Float32Array(8);
    const frame = device.createBuffer({ size: params.byteLength, usage: usage.UNIFORM | usage.COPY_DST });
    const motion = device.createBuffer({ size: count * 16, usage: usage.STORAGE });
    const buffers = [frame, upload(yarn.points, usage.STORAGE), motion, motion];
    const bind = (pipeline, ...slots) => device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: slots.map(binding => ({ binding, resource: { buffer: buffers[binding] } })),
    });
    const compute = bind(comb, 0, 1, 2), surface = bind(shell, 0), hair = bind(thread, 0, 1, 3);
    let depth;
    return {
      close: () => device.destroy(),
      queued() {
        let busy = true;
        const done = () => { busy = false; };
        device.queue.onSubmittedWorkDone().then(done, done);
        return () => busy;
      },
      trim() {
        depth?.destroy();
        depth = null;
        // Shrinking the canvas alone keeps the old surfaces until the next draw.
        context.unconfigure();
        canvas.width = canvas.height = 1;
      },
      draw({ width, pointer, mode, seconds }) {
        if (width !== canvas.width || !depth) {
          canvas.width = width;
          canvas.height = Math.round(width * .475);
          if (!depth) context.configure({ device, format, alphaMode: 'premultiplied' });
          depth?.destroy();
          depth = device.createTexture({ size: [width, canvas.height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
        }
        params.set([pointer.x / 1.52, -pointer.y, pointer.active, seconds, mode]);
        device.queue.writeBuffer(frame, 0, params);
        const encoder = device.createCommandEncoder();
        const update = encoder.beginComputePass();
        update.setPipeline(comb);
        update.setBindGroup(0, compute);
        update.dispatchWorkgroups(Math.ceil(count / 64));
        update.end();
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }],
          depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
        });
        pass.setPipeline(shell);
        pass.setBindGroup(0, surface);
        pass.setVertexBuffer(0, points);
        pass.setIndexBuffer(faces, 'uint16');
        pass.drawIndexed(indices);
        pass.setPipeline(thread);
        pass.setBindGroup(0, hair);
        pass.draw(3 * count);
        pass.end();
        device.queue.submit([encoder.finish()]);
        return canvas.transferToImageBitmap();
      },
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
