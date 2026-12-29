# ebag文件名问题

# 问题

E2520\_3381\_Master\_Pavaro\_0\_2026-06-12-17:49:58\_2026-06-12-17:50:58.ebag

## 1.文件名同步问题

### bos上存储

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/1GXn451GxvPyGqDQ/img/8594f650-2c8d-49c6-a720-61f1d23eb3f3.png)

### mac上下载后

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/1GXn451GxvPyGqDQ/img/d32bef2e-9252-4e45-8285-1ada6f8a15ee.png)

### copy到移动硬盘，挂载到ubuntu电脑上

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/1GXn451GxvPyGqDQ/img/d5eef34e-d347-4d44-b9df-167ebbbfd606.png)

## 2.ebag切片问题

ebag文件的时间范围 本来从文件名就能截取到， 如原来的db3,可截取

现在只能通过baginfo -f读取， 增加IO成本

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/1GXn451GxvPyGqDQ/img/9f4d5746-0860-47cd-888c-05a5ad08377a.png)

# 文件名规范

![image.png](https://alidocs.oss-cn-zhangjiakou.aliyuncs.com/res/1GXn451GxvPyGqDQ/img/738f4530-5342-4b0f-9149-e0efe4dac3bd.png)