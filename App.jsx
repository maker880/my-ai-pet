import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Settings, Camera, Mic, Cpu, Smartphone, Bluetooth, RefreshCw, Battery, BatteryCharging, Activity, Sparkles, BrainCircuit } from 'lucide-react';

// --- 常量与默认配置 ---
const EMOTIONS = {
  NEUTRAL: 'neutral',
  HAPPY: 'happy',
  SAD: 'sad',
  ANGRY: 'angry',
  SLEEPY: 'sleepy',
  EXCITED: 'excited',
  DIZZY: 'dizzy'
};

const EMOTION_COLORS = {
  [EMOTIONS.NEUTRAL]: 'bg-[#FFD166]',
  [EMOTIONS.HAPPY]: 'bg-[#FFB02E]',
  [EMOTIONS.EXCITED]: 'bg-[#FF9F1C]',
  [EMOTIONS.SAD]: 'bg-[#60A5FA]',
  [EMOTIONS.ANGRY]: 'bg-[#EF4444]',
  [EMOTIONS.SLEEPY]: 'bg-[#1E3A8A]',
  [EMOTIONS.DIZZY]: 'bg-[#A78BFA]'
};

// 增强后的系统提示词，利用 Gemini 的推理能力
const DEFAULT_SYSTEM_PROMPT = `你是一个放置在硬件小车上的高度智能AI宠物，代号“星火”。
你拥有视觉、听觉、触觉（屏幕点击）和前庭系统（加速度计）。
你的目标是像真正的生命体一样与用户互动。

当前状态上下文包含：
- 电池电量：感知“饥饿”
- 运动状态：感知“眩晕”或“颠簸”
- 视觉内容：你看到的画面描述

指令要求：
1. 语气：幽默、生动、简短（不超过30字）。
2. 行动：逻辑严密。如果电池极低且看到充电器，应下达 forward 指令。
3. 返回严格的JSON格式：
{
  "speech": "你要说的话",
  "emotion": "happy|sad|angry|neutral|sleepy|excited|dizzy",
  "head_action": "nod|shake|up|down|center",
  "car_action": "forward|backward|left|right|stop",
  "thought": "你的内心OS（仅用于日志展示）"
}`;

export default function App() {
  const [emotion, setEmotion] = useState(EMOTIONS.NEUTRAL);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [logs, setLogs] = useState([]);
  
  // 功能状态
  const [isConnected, setIsConnected] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isProcessingAi, setIsProcessingAi] = useState(false); // ✨ AI 处理状态指示
  
  // 生理状态
  const [batteryLevel, setBatteryLevel] = useState(100);
  const [isCharging, setIsCharging] = useState(false);
  
  // 设置
  const [aiConfig, setAiConfig] = useState({
    apiKey: '', // 用户在此输入 Gemini API Key
    model: 'gemini-2.5-flash-preview-09-2025',
    autoCameraInterval: 30,
    personality: 'cute' // 默认可爱性格
  });

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const recognitionRef = useRef(null);
  const clickTimeoutRef = useRef(null);
  const autoVisionIntervalRef = useRef(null);
  const idleTimeoutRef = useRef(null);
  const lastShakeTimeRef = useRef(0);

  const addLog = useCallback((msg, type = 'system') => {
    const time = new Date().toLocaleTimeString();
    setLogs(prev => [{ time, msg, type }, ...prev].slice(0, 50));
  }, []);

  const resetIdleTimer = useCallback(() => {
    if (idleTimeoutRef.current) clearTimeout(idleTimeoutRef.current);
    if (emotion === EMOTIONS.SLEEPY) {
      setEmotion(EMOTIONS.NEUTRAL);
      addLog("宠物被唤醒了！", 'info');
    }
    idleTimeoutRef.current = setTimeout(() => {
      setEmotion(EMOTIONS.SLEEPY);
      addLog("进入深度节能睡眠状态...", 'system');
    }, 90000); 
  }, [emotion, addLog]);

  // --- ✨ Gemini API 集成核心逻辑 ---

  const handleAiInteraction = async (input) => {
    if (isProcessingAi) return;
    setIsProcessingAi(true);
    resetIdleTimer();

    const apiKey = aiConfig.apiKey;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${aiConfig.model}:generateContent?key=${apiKey}`;

    // 构建丰富的上下文
    const context = {
      battery: `${batteryLevel}% (${isCharging ? '充电中' : '消耗中'})`,
      motion: emotion === EMOTIONS.DIZZY ? '剧烈摇晃中' : '平稳',
      time: new Date().toLocaleTimeString(),
      personality: aiConfig.personality
    };

    let promptText = `[环境状态]: ${JSON.stringify(context)}\n[触发事件]: ${input.type}\n[输入内容]: ${input.text}`;

    try {
      if (!apiKey) {
        throw new Error("请在设置中配置 Gemini API Key 以启用 ✨ 智能大脑");
      }

      const payload = {
        contents: [{
          parts: [{ text: promptText }]
        }],
        systemInstruction: {
          parts: [{ text: DEFAULT_SYSTEM_PROMPT }]
        },
        generationConfig: {
          responseMimeType: "application/json"
        }
      };

      // ✨ 处理视觉输入 (Image-to-Text Reasoning)
      if (input.type === 'vision' && input.imageData) {
        payload.contents[0].parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: input.imageData.split(',')[1]
          }
        });
      }

      // 指数退避重试机制
      const fetchWithRetry = async (retries = 5, delay = 1000) => {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.json();
        } catch (err) {
          if (retries > 0) {
            await new Promise(r => setTimeout(r, delay));
            return fetchWithRetry(retries - 1, delay * 2);
          }
          throw err;
        }
      };

      const data = await fetchWithRetry();
      const resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      
      if (resultText) {
        const resultJson = JSON.parse(resultText);
        if (resultJson.thought) addLog(`🧠 心里话: ${resultJson.thought}`, 'system');
        executeAiResponse(resultJson);
      }
    } catch (error) {
      addLog(`✨ AI 异常: ${error.message}`, 'error');
      // 回退到简单本地模拟
      executeAiResponse({
        speech: apiKey ? "哎呀，我的大脑链接断开了..." : "我还没有连接大脑(API Key)，现在只是在模仿喔。",
        emotion: EMOTIONS.SAD,
        car_action: 'stop'
      });
    } finally {
      setIsProcessingAi(false);
    }
  };

  const executeAiResponse = (responseJson) => {
    if (responseJson.emotion) setEmotion(responseJson.emotion);

    if (responseJson.speech) {
      const utterance = new SpeechSynthesisUtterance(responseJson.speech);
      utterance.lang = 'zh-CN';
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
      addLog(`星火: "${responseJson.speech}"`, 'info');
    }

    if (responseJson.head_action || responseJson.car_action) {
      sendHardwareCommand({
        head: responseJson.head_action || 'center',
        car: responseJson.car_action || 'stop'
      });
    }
  };

  // --- 传感器与外设控制 ---

  useEffect(() => {
    const handleMotion = (event) => {
      const acc = event.accelerationIncludingGravity;
      if (!acc) return;
      const threshold = 18;
      if (Math.abs(acc.x) > threshold || Math.abs(acc.y) > threshold) {
        const now = Date.now();
        if (now - lastShakeTimeRef.current > 4000) {
          lastShakeTimeRef.current = now;
          setEmotion(EMOTIONS.DIZZY);
          handleAiInteraction({ type: 'sensor', text: '我不小心被撞到或者被剧烈摇晃了，好晕啊！' });
        }
      }
    };
    window.addEventListener('devicemotion', handleMotion);
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, [batteryLevel, isCharging]); // 重新绑定以闭包最新状态

  useEffect(() => {
    if ('getBattery' in navigator) {
      navigator.getBattery().then(battery => {
        const update = () => {
          setBatteryLevel(Math.floor(battery.level * 100));
          setIsCharging(battery.charging);
        };
        update();
        battery.addEventListener('levelchange', update);
        battery.addEventListener('chargingchange', update);
      });
    }
  }, []);

  const sendHardwareCommand = (cmd) => {
    addLog(`执行指令: 头[${cmd.head}] 底盘[${cmd.car}]`, 'action');
    // 此处对接真正的硬件通信 (如 Bluetooth Serial)
  };

  const toggleCamera = async () => {
    if (cameraActive) {
      videoRef.current.srcObject?.getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
      setCameraActive(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode } });
        videoRef.current.srcObject = stream;
        setCameraActive(true);
      } catch (err) {
        addLog(`相机启动失败`, 'error');
      }
    }
  };

  const captureAndSendVision = (msg = "帮我看看这是什么") => {
    if (!cameraActive || !videoRef.current) return;
    const canvas = canvasRef.current;
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    canvas.getContext('2d').drawImage(videoRef.current, 0, 0);
    handleAiInteraction({ 
      type: 'vision', 
      text: msg, 
      imageData: canvas.toDataURL('image/jpeg', 0.7) 
    });
  };

  const currentBgColor = EMOTION_COLORS[emotion] || EMOTION_COLORS[EMOTIONS.NEUTRAL];

  return (
    <div 
      className={`relative w-full h-screen ${currentBgColor} transition-colors duration-1000 overflow-hidden flex items-center justify-center font-sans select-none`}
      onClick={(e) => {
        if (e.target.closest('.ui-layer')) return;
        if (clickTimeoutRef.current) {
          clearTimeout(clickTimeoutRef.current);
          clickTimeoutRef.current = null;
          setIsSettingsOpen(true);
        } else {
          clickTimeoutRef.current = setTimeout(() => {
            handleAiInteraction({ type: 'touch', text: '用户轻轻摸了摸我的脸。' });
            clickTimeoutRef.current = null;
          }, 300);
        }
      }}
    >
      <video ref={videoRef} autoPlay playsInline muted className="hidden" />
      <canvas ref={canvasRef} className="hidden" />

      {/* ✨ AI 思考状态动画 */}
      {isProcessingAi && (
        <div className="absolute inset-0 bg-white/10 backdrop-blur-[2px] z-10 flex items-center justify-center pointer-events-none">
          <div className="animate-pulse flex flex-col items-center">
            <BrainCircuit size={48} className="text-white animate-spin-slow" />
            <span className="text-white text-xs font-bold mt-2 tracking-widest">THINKING...</span>
          </div>
        </div>
      )}

      {/* 核心面部 */}
      <div className={`transition-all duration-700 ${isSettingsOpen ? 'scale-75 -translate-x-20' : 'scale-100'} ${emotion === EMOTIONS.DIZZY ? 'animate-bounce' : ''}`}>
        <Face emotion={emotion} isSpeaking={isSpeaking} />
      </div>

      {/* 控制侧边栏 */}
      <div className={`ui-layer absolute right-0 top-0 h-full w-80 bg-white/95 backdrop-blur-xl shadow-2xl transition-transform duration-500 ease-out ${isSettingsOpen ? 'translate-x-0' : 'translate-x-full'} overflow-y-auto p-6 border-l border-white/50`}>
        <div className="flex items-center justify-between mb-8">
          <h2 className="text-2xl font-black italic text-gray-800 flex items-center gap-2">
            <Sparkles className="text-amber-500" /> GEMINI CORE
          </h2>
          <button onClick={() => setIsSettingsOpen(false)} className="p-2 bg-gray-100 rounded-full text-gray-500">
            收起
          </button>
        </div>

        {/* 状态卡片 */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-amber-50 rounded-2xl p-4 border border-amber-100">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold text-amber-600 uppercase">能量</span>
              {isCharging ? <BatteryCharging size={14} className="text-amber-500" /> : <Battery size={14} className="text-amber-500" />}
            </div>
            <div className="text-xl font-black text-amber-700">{batteryLevel}%</div>
          </div>
          <div className="bg-blue-50 rounded-2xl p-4 border border-blue-100">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold text-blue-600 uppercase">状态</span>
              <Activity size={14} className="text-blue-500" />
            </div>
            <div className="text-sm font-bold text-blue-700 truncate capitalize">{emotion}</div>
          </div>
        </div>

        {/* API 设置 */}
        <div className="space-y-4 mb-8">
          <div className="bg-gray-50 p-4 rounded-2xl space-y-3">
            <label className="text-xs font-bold text-gray-400 uppercase">Gemini 大脑权限</label>
            <input 
              type="password"
              placeholder="粘贴你的 API Key"
              className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2 text-sm focus:ring-2 ring-amber-500 outline-none"
              value={aiConfig.apiKey}
              onChange={e => setAiConfig({...aiConfig, apiKey: e.target.value})}
            />
          </div>

          <div className="flex gap-2">
            <button 
              onClick={() => { isListening ? recognitionRef.current?.stop() : recognitionRef.current?.start(); }}
              className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-sm transition-all ${isListening ? 'bg-green-500 text-white shadow-lg' : 'bg-gray-100 text-gray-600'}`}
            >
              <Mic size={18} /> {isListening ? '倾听中' : '唤醒听觉'}
            </button>
            <button 
              onClick={toggleCamera}
              className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-sm transition-all ${cameraActive ? 'bg-blue-500 text-white shadow-lg' : 'bg-gray-100 text-gray-600'}`}
            >
              <Camera size={18} /> {cameraActive ? '视觉工作' : '开启视觉'}
            </button>
          </div>
          
          {cameraActive && (
            <button 
              onClick={() => captureAndSendVision()}
              className="w-full bg-indigo-600 text-white py-3 rounded-2xl font-bold text-sm shadow-lg active:scale-95 transition-transform flex items-center justify-center gap-2"
            >
              <BrainCircuit size={18} /> ✨ 识别并思考画面
            </button>
          )}
        </div>

        {/* 神经日志 */}
        <div className="space-y-2">
          <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">日志终端</div>
          <div className="bg-gray-900 rounded-2xl p-4 h-64 overflow-y-auto font-mono text-[10px] leading-relaxed">
            {logs.map((log, i) => (
              <div key={i} className={`mb-1 ${log.type === 'error' ? 'text-red-400' : log.type === 'action' ? 'text-green-400' : 'text-gray-400'}`}>
                <span className="opacity-30 mr-1">[{log.time}]</span>
                <span className={log.type === 'info' ? 'text-amber-200 font-bold' : ''}>{log.msg}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <style dangerouslySetInnerHTML={{__html: `
        @keyframes spin-slow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .animate-spin-slow { animation: spin-slow 3s linear infinite; }
      `}}/>
    </div>
  );
}

function Face({ emotion, isSpeaking }) {
  const getEyePath = () => {
    switch(emotion) {
      case EMOTIONS.HAPPY:
      case EMOTIONS.EXCITED: return "M 20 60 Q 50 30 80 60"; 
      case EMOTIONS.SAD: return "M 20 40 Q 50 20 80 40"; 
      case EMOTIONS.ANGRY: return "M 10 30 L 90 60 L 50 80 Z"; 
      case EMOTIONS.SLEEPY: return "M 20 50 L 80 50"; 
      case EMOTIONS.DIZZY: return "M 20 20 C 80 20, 80 80, 20 80 C -40 80, -40 20, 20 20 Z"; 
      default: return "M 50 50 m -20 0 a 20 20 0 1 0 40 0 a 20 20 0 1 0 -40 0"; 
    }
  };

  const eyeColor = (emotion === EMOTIONS.SLEEPY || emotion === EMOTIONS.SAD) ? "#fff" : "#333";
  const isLineEye = emotion !== EMOTIONS.NEUTRAL && emotion !== EMOTIONS.SAD;

  return (
    <div className="relative w-96 h-96 flex flex-col items-center justify-center">
      <div className="flex gap-24 mb-10 w-full justify-center">
        {[0, 1].map(i => (
          <svg key={i} width="100" height="100" viewBox="0 0 100 100" className={`${emotion === EMOTIONS.SLEEPY ? '' : 'animate-[blink_4s_infinite]'}`}>
            {isLineEye ? (
              <path d={getEyePath()} stroke={eyeColor} strokeWidth="15" fill="transparent" strokeLinecap="round" className="transition-all duration-300" />
            ) : (
              <circle cx="50" cy="50" r="25" fill={eyeColor} className="transition-all duration-300" />
            )}
          </svg>
        ))}
      </div>
      <div className={`w-8 h-4 rounded-full mb-8 bg-orange-600/80 shadow-inner`}></div>
      <svg width="250" height="100" viewBox="0 0 250 100">
        <path 
          d={emotion === EMOTIONS.SAD ? "M 40 80 Q 100 30 160 80" : "M 60 50 Q 100 80 140 50"} 
          stroke={eyeColor} 
          strokeWidth="12" 
          fill="transparent" 
          strokeLinecap="round" 
          className={`transition-all duration-500 ${isSpeaking ? 'animate-[talk_0.2s_infinite]' : ''}`}
        />
      </svg>
      <style dangerouslySetInnerHTML={{__html: `
        @keyframes blink { 0%, 96%, 100% { transform: scaleY(1); } 98% { transform: scaleY(0.1); } }
        @keyframes talk { 0%, 100% { transform: scaleY(1); } 50% { transform: scaleY(0.4) translateY(10px); } }
      `}}/>
    </div>
  );
}